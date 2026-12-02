# Extension-next: plan

**Status:** proposal for a person to accept · 27 November 2026 · phases E1 to E4 built in [`extension-next/`](../../extension-next/README.md), not yet tried on a real GitLab ([plan, section 4](plan.md#4-status-of-the-build))
**Read with:** [specification](specification.md), [UX specification](ux.md)

Seven phases, and E4b added on 30 November 2026. Each ends with something a developer can use, and each has an exit a person checks. No phase starts before the one above it has passed its exit. Phase E0 writes no product code: it settles the risks on the team's real GitLab first.

Sizes are relative: **S** a day or two, **M** about a week, **L** two weeks or more, for one developer with an agent.

## 1. Constraints for every task

- **Where:** a new package `extension-next/`. Nothing under `internal/`, `cmd/`, `extension/` or `e2e/` changes. The Go server, the web app and the current extension keep working and keep passing `npm run verify`.
- **Stack:** Manifest V3, Chrome 120 or newer, TypeScript in strict mode, esbuild as in the current extension, React 19 for the side panel and the full view. No dependency the app does not already have; anything else needs a person's approval.
- **Shared, not copied:** the design system and the screens are imported from `app/src`. A screen that must behave differently in the extension gets a prop, not a copy.
- **Pure core:** `extension-next/src/core/**` imports nothing from `chrome`, the DOM or the network and never reads the current time. A test fails otherwise, as `purity.test.ts` did in the TypeScript backend.
- **One notifier:** only `src/engine/dispatcher.ts` calls `chrome.notifications`. A test fails otherwise.
- **One place that knows GitLab:** only `src/gitlab/**` holds a GitLab path or reads a GitLab answer.
- **Service worker without memory:** no module-level state that a restart would lose. Every handler starts from storage.
- **Tests first,** named after the use case: `it('UC-07 A1: a commitment moves the next reminder', …)`. No test talks to a real GitLab: unit tests use `FakeGitLab`, end-to-end tests load the unpacked extension in Playwright against a stub GitLab server in `extension-next/e2e/gitlab-stub/`.
- **Verification:** `npm run verify` gains the package's typecheck, lint, unit tests and end-to-end tests. A task is done when it is green.
- **Closed schemas:** `team.json` and the member files refuse unknown fields. A test fails when a schema names `diff`, `description`, `body`, `content`, `comment` or `reason`.

## 2. Target layout

```text
extension-next/
  manifest.json
  src/
    core/            PURE: clock, timeline, holder, choose_reviewers, ladder,
                     agreement_rules, plan_rules, percentiles
    gitlab/          port.ts, reader.ts, writer.ts, fake.ts
    teamspace/       schemas.ts, reader.ts, writer.ts, discover.ts
    engine/          sync.ts, cache.ts, evaluator.ts, dispatcher.ts, badge.ts,
                     local_api.ts, index.ts (the service worker)
    content/         detect.ts, panel/, write_bridge.ts
    ui/              popup/, shell/ (side panel and full view), transport.ts
  e2e/               Playwright, gitlab-stub/
  spikes/            E0 only, deleted after E0
```

## E0 Spikes on the team's GitLab

**Size:** S · **Outcome:** each risk of [specification, section 10](specification.md#10-risks-and-how-each-is-settled-before-building) has a recorded result, and decisions N2, N3 and N4 are taken by a person.

A throwaway unpacked extension in `extension-next/spikes/` with one button per check. Each result is written into the specification's risk table: the GitLab version, what was sent, what came back.

### E0.1 Reading with the session from the service worker (S2)

- **AC:** 1. `GET /api/v4/user` from the service worker, with host access and `credentials: 'include'`, returns the signed-in user. 2. The same after Chrome restarted and no GitLab tab is open. 3. The same request from a content script. The result names which of the two works.

### E0.2 Writing with the session (S1, S6)

- **AC:** 1. From a content script on an MR page, with the page's CSRF token, `PUT …/merge_requests/:iid` with `reviewer_ids` changes the reviewer. 2. `POST` and `PUT …/repository/files/…` create and change a file on a branch of a test project; a `PUT` with an old `last_commit_id` is refused. 3. Re-requesting a review: the request that works on this GitLab version is recorded, or that none does. 4. Each of the three repeated with a GitLab access token from the service worker.

### E0.3 The team space's permissions (S3)

- **AC:** 1. A Developer of the group creates a project, or the refusal is recorded. 2. A Developer of that project pushes to the branch `members` and is refused on the default branch. 3. `GET /projects?topic=balto-team&membership=true` finds the project for a member and not for a non-member.

### E0.4 Chrome's surfaces (S4)

- **AC:** 1. A click on a notification opens the side panel, or the refusal is recorded. 2. A notification with two buttons shows both on macOS and on Windows. 3. An alarm every 30 seconds wakes the service worker for an hour with Chrome in the background.

### E0.5 The reading budget (S5)

- **AC:** 1. The number of requests for one sweep of the team's real projects is counted, with and without `updated_after`. 2. GitLab's rate-limit headers are recorded. 3. The intervals of [specification, section 3.2](specification.md#32-what-the-extension-reads-from-gitlab) are confirmed or changed.

**Exit:** a person reads the results and settles N2, N3 and N4. If S1 and S2 both fail without a token, N2 becomes "a GitLab access token is required", and Setup gains one step.

## E1 Alone: my merge requests in the popup

**Size:** M · **Covers:** UC-28, UC-30, UC-24 (reading), UC-04 (deriving), UC-06 step 1 · **Outcome:** a developer installs the extension, allows their GitLab, and sees "Waiting on me" with correct clocks. No team, no writes, no notifications.

### E1.1 Package, manifest and build

- **Files:** `extension-next/package.json`, `manifest.json`, `build.mjs`, `tsconfig.json`; `scripts/verify.sh`
- **AC:** 1. `npm --prefix extension-next run build` writes `dist/` that Chrome loads without a warning. 2. The manifest asks for `storage`, `alarms`, `notifications`, `sidePanel`, `scripting`, `activeTab` and no fixed host; a test fails when it names one. 3. `npm run verify` runs the package's checks.

### E1.2 Core: working clock and timeline

- **Files:** `src/core/clock/**`, `src/core/timeline/**`, taken from git commit "Copy of Balto before the Go port", `legacy/backend-ts/src/core/`, with their tests
- **AC:** 1. Every clock and timeline test of that commit passes unchanged. 2. The purity test passes. 3. The same fixtures give the same holder as the Go core for three recorded MRs, compared by a fixture file both read.

### E1.3 GitLab port and reader

- **Files:** `src/gitlab/port.ts`, `reader.ts`, `fake.ts`
- **Interface:** `GitLabPort { me(); myMergeRequests(); mergeRequest(project, iid); version() }`
- **AC:** 1. The reader of the current extension is reused behind the port; its tests pass. 2. `myMergeRequests` returns the open MRs where the member is reviewer or author. 3. A missing field gives `reader_out_of_date`, never a guess (rule 19). 4. Only `GET`, only `/api/v4`, only the allowed address: a test fails for anything else.

### E1.4 Sync and cache

- **Files:** `src/engine/sync.ts`, `cache.ts`, `index.ts`
- **AC:** 1. An alarm reads my MRs every 2 minutes; an event from a GitLab page reads at once. 2. After the service worker is stopped and started, the popup shows the cached MRs without a read. 3. Unreachable GitLab keeps the cache and records since when. 4. "Forget everything" empties storage and the cache.

### E1.5 Evaluator

- **Files:** `src/engine/evaluator.ts`
- **AC:** 1. For each cached MR it returns holder, clock state, time left in working hours and the allowed actions, with the default agreement and the member's local hours. 2. UC-04 A1, A4 and E2 pass as tests. 3. Nothing is returned for an MR whose data is incomplete; the reason is.

### E1.6 Setup, popup and icon

- **Files:** `src/ui/popup/**`, `src/engine/badge.ts`, `src/content/detect.ts`
- **AC:** 1. Setup follows [UX, section 3](ux.md#3-setup-the-first-run), with UC-28 E1 to E4. 2. The popup shows every state of [UX, section 4](ux.md#4-x1-popup). 3. The icon follows [UX, section 2](ux.md#2-x0-toolbar-icon). 4. An end-to-end test installs the extension against the stub, completes Setup and reads two rows.

**Exit:** two developers use it for three days on the real GitLab. The clocks agree with what the current Balto shows for the same MRs.

## E2 Reminders

**Size:** M · **Covers:** the ladder for the member's own MRs, UC-07 A2, UC-12 kept locally · **Outcome:** the extension reminds its user, within their hours, never about something already done.

### E2.1 The ladder in the core

- **Files:** `src/core/ladder/**`, from the same commit
- **AC:** 1. Given MRs, hours, the agreement and the log of what was shown, it returns what is due now for one recipient. 2. The ladder tests of that commit pass. 3. The same input twice gives the same output.

### E2.2 Dispatcher

- **Files:** `src/engine/dispatcher.ts`
- **AC:** 1. Before showing, it reads the MR again and shows nothing when the holder changed. 2. The daily cap, working hours, time off and the review session hold a notification; urgent passes the cap only. 3. A newer notification for the same MR replaces the older; one for an MR that no longer waits is withdrawn. 4. The test for "only the dispatcher notifies" passes. 5. Buttons follow [UX, section 7](ux.md#7-x4-notifications).

### E2.3 Inbox, hours and settings

- **AC:** 1. The inbox lists 14 days, each entry with the MR's current state. 2. Working hours and time off are edited and kept in this browser. 3. Settings says when Chrome or the system blocks notifications.

### E2.4 Digest and the list before the weekend

- **AC:** 1. One digest a day at the set time, only when something waits. 2. One list on the last working day of the member's week.

**Exit:** a week of use by the same two developers. Every reminder shown was about an MR that was really waiting on them. A reminder that was wrong is a defect that blocks E3.

## E3 Side panel, card and the panel on the page

**Size:** L · **Covers:** UC-06, UC-08, UC-25, UC-10, and the first writes · **Outcome:** the queue is worked beside GitLab, and a reviewer is set, taken, handed off and re-requested with one click.

### E3.1 The app's shell in the extension

- **Files:** `src/ui/shell/**`, `src/ui/transport.ts`; a transport seam in `app/src/platform/api.ts`
- **AC:** 1. One bundle serves the side panel (Compact) and the full view (Expanded). 2. The app's screens get their data through a transport: `fetch` in the web app, a message to the service worker in the extension. The web app's tests pass unchanged. 3. ▣ and ⤢ behave as [UX, section 1](ux.md#1-five-surfaces-one-job-each).

### E3.2 The local app API

- **Files:** `src/engine/local_api.ts`
- **AC:** 1. It answers the queue, "My MRs", and the MR card in the shapes of `api/openapi.yaml`; every answer is checked against the contract in tests. 2. A path it does not serve answers `not_found`, and the screen that needs it is not in the navigation.

### E3.3 The panel on the MR page

- **AC:** 1. It starts as a pill with the words of [UX, section 6](ux.md#6-x3-panel-on-the-mr-page). 2. It stays a pill while the side panel shows the same MR. 3. The shadow-root and focus rules of the current panel hold; its tests pass.

### E3.4 Writing to GitLab: the reviewer field

- **Files:** `src/gitlab/writer.ts`, `src/content/write_bridge.ts`
- **AC:** 1. "Set as reviewer", "Take it", "Hand off" and "Hand back" make exactly the request E0.2 recorded. 2. A test fails when the writer can send anything but a change of reviewers or a file of the team space. 3. A refusal from GitLab is shown in GitLab's words and changes nothing. 4. Nothing is written without a click: no writer call is reachable from an alarm.

**Exit, and decision N1.** After two weeks of use, a person decides whether extension-next continues to E4, replaces the server, or stops here as the "only my merge requests" companion.

## E4 The team space

**Size:** L · **Covers:** UC-29, UC-05, UC-07, UC-09, UC-12, UC-20, UC-21 · **Outcome:** a team shares its agreement, hours and time off; Balto suggests the next developer; everyone's browser agrees.

### E4.1 Reading the team space

- **Files:** `src/teamspace/schemas.ts`, `reader.ts`, `discover.ts`
- **AC:** 1. Spaces are found by topic among the member's projects. 2. Both files are validated as closed schemas; a bad file is ignored with a banner and named. 3. Only files whose content changed are fetched. 4. Admin means Maintainer or Owner of the space.

### E4.2 Creating the team space

- **AC:** UC-29 main flow, A1, E1 and E2, with the requests E0.3 recorded.

### E4.3 The member file

- **Files:** `src/teamspace/writer.ts`
- **AC:** 1. Only the member's own file is ever written; a test fails otherwise. 2. Hours, time off and availability move from this browser to the file when a member joins a team, after they confirm. 3. Past entries are dropped at each write. 4. A refused push says which GitLab role is missing.

### E4.4 The team's merge requests, people and projects

- **AC:** 1. The sweep of [specification, section 3.2](specification.md#32-what-the-extension-reads-from-gitlab) stays within the budget of E0.5. 2. Team, Projects and the "Team" tab show what [UX](ux.md) says, including members without Balto. 3. An admin tracks a project from the popup.

### E4.5 The next developer

- **Files:** `src/core/choose_reviewers/**`, from the same commit
- **AC:** 1. Its tests pass unchanged: deterministic, counting reviews assigned (rule 18). 2. Two browsers with the same data name the same person; a test runs the evaluator twice from two caches. 3. The author sees the suggestion with its reason; nothing is set without a click (decision N5). 4. UC-05 A1, A4, A10 and E1 pass as tests.

### E4.6 Commitments, hand-offs and take-over

- **AC:** 1. UC-07 A1, A3, E1, E2 and E3 pass, with commitments and "wrong person" in the member file and hand-offs counted from GitLab's own reviewer changes. 2. UC-06 A5 passes: a take-over is refused before the target is missed and while a commitment stands.

### E4.7 The ladder for authors and admins

- **AC:** 1. The author's browser offers to reassign at the target plus buffer, and at once after a missed commitment. 2. An admin's browser reports "Needs owner" and "reader out of date" once.

**Exit:** the whole team uses it for two weeks beside the current Balto. A person compares who was named and when in both.

## E4b The queue, faster: shortcuts to GitLab, Dismissed, archived projects

**Size:** M to L · **Covers:** UC-31, UC-06 A6, UC-30 E1 and UC-07 A2 as proposed in [UX, section 12.9](ux.md#129-proposed-use-cases); UC-06, UC-08 · **Outcome:** GitLab is one click from every MR; every action is on the row; an MR can be dismissed and restored; MRs of archived projects are gone; the view holds still.

**Asked for on 30 November 2026** by the person directing the work, first as a plan, then built the same day ("implement the plan"); what is built and what differs is in [section 4](#4-status-of-the-build). The design, the findings behind it and the decisions Q1 to Q9 are in [UX, section 12](ux.md#12-proposed-the-queue-faster-phase-e4b). It changes only `extension-next/`. It adds no permission to the manifest, no write to GitLab and no field to the team space. The tasks are in the order to build them; E4b.1 is a defect and can ship alone, and so can E4b.10 (the icon opens the side panel).

### E4b.1 Projects archived in GitLab (defect)

- **Cause:** GitLab's list of all merge requests returns MRs of archived projects unless asked not to (`non_archived`, off by default there), and an MR's own answer does not say whether its project is archived. GitLab's list of one project's MRs has no such filter.
- **Files:** `src/gitlab/api.ts`, `port.ts`, `src/engine/sync.ts`, `model.ts`, `src/ui/app/screens.ts` (Projects), `test/gitlab_model.ts`
- **Interface:** `GitLabPort.projectArchived(projectPath): Promise<Result<boolean>>`, read from the project's own record; `Cache.archived: Record<projectPath, { archived: boolean; readAt: Instant }>`.
- **AC:** 1. Both reads of `myMergeRequests` ask for MRs of projects that are not archived. 2. The project's record is the truth: for each project that has an MR in the cache, and for each tracked project, `archived` is read once a day and on "Refresh"; an MR of an archived project is not kept, also when its page is opened (`readOne`). 3. `syncTeam` reads no MRs of a tracked project that is archived; Projects shows "Archived in GitLab · not read" and offers an admin "Stop tracking". 4. A record without a boolean `archived` gives `reader_out_of_date`, never a guess (rule 19). 5. Such an MR is in no list, not in the icon's number, has no reminder and no pill; a notification on screen for it is withdrawn. 6. After the project is unarchived its MRs are back at the next read. 7. The requests added stay within the budget of E0.5: one per project a day.
- **Tests first:** `it('UC-30 E1: an MR of an archived project is not shown, counted or reminded about', …)`, `it('UC-21 A2: a tracked project archived in GitLab is not read', …)`, `it('UC-30 E1: a project record without "archived" is reader out of date', …)`.

### E4b.2 Links to GitLab

- **Files:** `src/gitlab/links.ts` (new, pure), `src/engine/evaluate.ts`, `model.ts`, `src/ui/transport.ts`
- **Interface:** `MrView.links: { overview; changes; pipeline: string | null; ticket: string | null; projectMrs }` and `Snapshot.links: { myMrs; members: string | null }`, built from the MR's `webUrl` as GitLab gave it, the observation's `jiraUrl` and the allowed address.
- **AC:** 1. No file outside `src/gitlab/` builds a GitLab address; the lint rule that guards `/api/v4` also refuses `/-/`, `/diffs`, `/pipelines` and `/dashboard` elsewhere, and the "Manage people in GitLab" link moves behind it. 2. `openInGitLab(url)` brings forward a tab that already shows the same MR and moves it to the part asked for; otherwise it opens a tab beside the current one. 3. Opening a link sends no request from the extension: the guard's test for "never reads code or diffs" still passes. 4. E0 gains one check: the addresses of Changes and Pipeline on the team's GitLab version.
- **Tests first:** `it('UC-06 A6: the links of an MR come from its own link, also under a sub-path', …)`.

### E4b.3 A redraw that holds still, and drawn icons

- **Files:** `src/ui/dom.ts`, `src/ui/icons.ts` (new), `src/ui/app/app.ts`, `src/ui/popup/popup.ts`, `src/ui/balto.css`
- **AC:** 1. A snapshot equal to the one shown redraws nothing. 2. A redraw keeps the scroll position of each scrolling area, the focused control (by a stable id per row and control), the open details and an open menu. 3. The text characters used as icons are replaced by inline drawings in the current colour, each with a name for screen readers or hidden from them beside a label. 4. A test draws Home twice with a changed clock and finds the same focused element and scroll position.
- **Why first:** the menu and the details of E4b.5 would close at every read without it.

### E4b.4 Dismiss in the engine

- **Files:** `src/engine/model.ts`, `evaluate.ts`, `service.ts`, `dispatcher.ts`, `badge.ts`, `sync.ts`
- **Interface:** `Log.dismissed: Record<key, { at: Instant; round: number; held: boolean }>`; messages `{ type: 'act'; act: 'dismiss' | 'restore'; key }`; `Board.dismissed` and `Board.snoozed`; `MrView.dismissedAt`, `MrView.returned`; the actions `'dismiss'` and `'restore'` in `MrView.actions`.
- **AC:** 1. A dismissed MR is in `Board.dismissed` and in no other list; the evaluator plans no reminder for it, the icon does not count it, the digest and the list before the weekend leave it out, and its notification on screen is withdrawn. 2. It returns by itself when the member holds it and either did not hold it when dismissing or the round is higher; the entry is removed and the view says so once. 3. Entries, and snoozes, of MRs that are no longer open are pruned at each read. 4. Nothing is sent to GitLab and nothing is written to the team space: the test "rule 1" and the writer's guard pass unchanged. 5. The entry holds a key, a time, a number and a flag, and no text. 6. A snoozed MR is in `Board.snoozed` with its moment; `snooze` with `until: null` wakes it. 7. The views decide none of this: they show the lists and the actions the engine returns.
- **Tests first:** `it('UC-31: a dismissed MR leaves the lists, the number and the reminders', …)`, `it('UC-31 A1: Restore puts it back', …)`, `it('UC-31 A2: asked to review after dismissing, it returns', …)`, `it('UC-31 A2: a new round with me as the holder returns it', …)`, `it('UC-31 A3: merged, it leaves Dismissed', …)`, `it('UC-31 E1: I stay the reviewer in GitLab and the author is still offered Reassign', …)`, `it('UC-07 A2: a snoozed MR is listed with the moment it returns', …)`.

### E4b.5 The row, its details and "More"

- **Files:** `src/ui/dom.ts` (`mrRow`), `src/ui/menu.ts` (new), `src/ui/app/screens.ts`, `app.ts`, `balto.css`
- **AC:** 1. The row is as [UX, section 12.3](ux.md#123-the-mr-row): the title is a link to GitLab; one next action; details; "More"; "Dismiss". 2. The route `card`, "Back" and `openCard` are gone; a notification, the Inbox, the pill and "You are on !131" open Home on the right tab with that row's details open and in view, and "Dismissed" when the MR is dismissed. 3. The details hold what the card held, the sheets work from them, and one row is open at a time. 4. "More" is a menu by the rules for one: arrow keys, Home and End, Esc closes and returns the focus, a click outside closes; it lists the shortcuts of section 12.4 and only the actions the engine allows. 5. "Copy link" and "Copy reference" put exactly that on the clipboard. 6. `screens.ts` is split while it is touched: `home.ts`, `row_details.ts`, `sheets.ts`; the screens it does not touch stay.
- **Tests first:** `it('UC-06 A6: the title of a row is a link to the MR in GitLab', …)`, `it('UC-08: a row carries one next action, the rest is in More', …)`, an end-to-end test that opens the changes of an MR from the side panel in one click.

### E4b.6 "Snoozed" and "Dismissed", and Undo

- **Files:** `src/ui/app/home.ts`, `src/ui/dom.ts` (the undo line), `balto.css`
- **AC:** 1. Home ends with "Snoozed" (only when it holds something) and "Dismissed", closed when Balto opens, each with its count; tab counts and headings leave both out. 2. A dismissed row is dimmed, shows the holder and the state in words and "Dismissed 3 days ago", and offers "Restore"; its title is still a link. 3. After Dismiss or Snooze a line offers "Undo" for 8 seconds or until the next action; it can be reached by keyboard and is announced. 4. Dismissing a review the member holds adds "You are still its reviewer in GitLab" and "Hand off instead".
- **End-to-end:** `test('UC-31: dismiss from the side panel, find it under Dismissed, restore it', …)`.

### E4b.7 Popup and the panel on the MR page

- **Files:** `src/ui/popup/view.ts`, `src/content/pill.ts`, `content.ts`
- **AC:** 1. The popup's row is the same component: title link, "More" and "Dismiss" with the pointer or the focus; the footer line names how many are dismissed. Still no sheet and no field. 2. The pill and its card follow [UX, section 12.8](ux.md#128-what-changes-on-each-surface): "Dismiss" on the card, `Dismissed · Ana holds it` and "Restore" for a dismissed MR.

### E4b.8 Keys and the filter

- **AC:** 1. The keys of [UX, section 12.7](ux.md#127-keys) work while a row has the focus and never while a field has it; "?" lists them. 2. A filter field above a list of more than seven rows in the side panel, always in the full view: by reference, title, project, author and ticket, in this browser, with no request. "/" focuses it, Esc empties it.

### E4b.9 Documents, screenshots and the build

- **AC:** 1. `docs/use-cases.md` gains the accepted text of UC-31, UC-06 A6, UC-30 E1 and the line for UC-07 A2. 2. Sections 4, 5, 6 and 8 of the UX specification are rewritten in place and section 12 is removed; section 9 gains the words. 3. The specification's table of where data lives names "dismissed MRs" beside snoozes. 4. The screenshots in `extension-next/e2e/screenshots/` are taken again; the prototype gets a first line that says it predates E4b. 5. `extension-next/dist` is built again. 6. `npm run verify` is green.

### E4b.10 The icon opens the side panel

- **Decided on 30 November 2026** by the person directing the work ([UX, section 12.12](ux.md#1212-the-icon-opens-the-side-panel)). It depends on no other task of this phase and can ship with E4b.1.
- **Files:** `src/engine/model.ts`, `src/engine/index.ts`, `service.ts`, `chrome.ts`, `src/ui/app/screens.ts` (Settings), `src/ui/popup/view.ts`, `test/fake_chrome.ts`
- **Interface:** `Settings.iconOpens: 'panel' | 'popup'`, `'panel'` when nothing is stored; the message `{ type: 'settings'; iconOpens }`; one function `applyIconClick(stored)` that sets the action's popup (none, or `ui/popup/popup.html`) and `sidePanel.setPanelBehavior({ openPanelOnActionClick })`.
- **AC:** 1. Set up and with nothing chosen, a click on the icon opens the side panel: Chrome opens it itself, so no gesture is lost. 2. Until Setup is finished, and when GitLab says the member is not signed in, the icon opens the popup whatever the setting. 3. With "The popup" chosen in Settings the icon opens the popup as today. 4. `applyIconClick` runs when the service worker starts, after Setup's last step, after a change of the setting, after "Forget everything" and when the sign-in is lost or back; it reads storage each time and keeps nothing in memory. 5. Settings has "The Balto icon opens" with the two choices and the line that says which side is Chrome's choice. 6. The last step of Setup says that the icon now opens the side panel and offers "Open the side panel". 7. The manifest is unchanged: `default_popup` stays, so a browser that refuses the side panel still gets the popup.
- **Tests first:** `it('UC-28: once set up, the icon opens the side panel', …)`, `it('UC-28 A1: with the popup chosen in Settings, the icon opens the popup', …)`, `it('UC-28 E1: not signed in, the icon opens the popup', …)`.

### E4b.11 The Inbox: pills, icons and fast actions

- **Asked for on 30 November 2026** ([UX, section 12.13](ux.md#1213-the-inbox-pills-icons-and-fast-actions)). Build after E4b.5: an entry reuses the row, its "More" menu and the drawn icons.
- **Files:** `src/engine/model.ts`, `dispatcher.ts`, `service.ts`, `src/ui/dom.ts` (`statePill`, `movePill`, the short clock), `src/ui/app/inbox.ts` (new, out of `screens.ts`), `icons.ts`, `balto.css`
- **Interface:** `InboxEntry` gains `kind` (the reminder's step, a closed list), `event` (the sentence without the MR's title) and `mrTitle`; `Note` gains `event`. `Snapshot.inbox` becomes groups: `{ mr: string | null; entries: InboxEntry[]; view: MrView | null; settled: boolean }`, built in the engine. An entry stored before this has no `kind`: it is shown with a neutral icon and its old sentence until it is 14 days old.
- **AC:** 1. An entry is laid out as section 12.13: the moment with its icon, the MR as a link, at most four pills, the fast actions. 2. The pills come from the MR's view at the last read; the words of the states are `STATE_WORDS` unchanged; every pill has an icon and words, and no pill is higher than 20 px. 3. The fast actions are the MR's current `actions` from the engine, through the same component as the row; an entry of a merged, closed or no longer shown MR has none and is dimmed. No entry ever offers to merge or approve. 4. Entries about one MR are one group, newest first, with "2 earlier". 5. "Only what needs me" keeps the groups whose MR the member holds. 6. A sheet opened from the Inbox returns to the Inbox. 7. The state pill and the "whose move" pill are also on rows of "My MRs", the team's lists, "Dismissed" and in a row's details (decision Q15). 8. The entry holds no text but the reminder's own sentence and the MR's title, which the cache already holds; it never leaves this browser.
- **Tests first:** `it('X4 Inbox: an entry shows the state now, not the state of the reminder', …)`, `it('X4 Inbox: an entry of a review that waits on me offers Review and Commit to a time', …)`, `it('X4 Inbox: a merged MR\'s entry is dimmed and offers nothing', …)`, `it('X4 Inbox: three reminders about one MR are one entry with "2 earlier"', …)`, `it('rule 1: no entry offers to merge or approve', …)`; an end-to-end test that commits to a time from the Inbox and stays there.

### E4b.12 The people to reassign to, and the Overview

- **Asked for on 30 November 2026,** while the phase was being built ([UX, sections 12.14 and 12.15](ux.md#1214-when-the-time-has-passed-the-people-to-reassign-to)).
- **Files:** `src/ui/app/sheets.ts`, `src/engine/service.ts` (`isOffToday`, `PersonRow.off`), `dispatcher.ts`; `src/engine/tree.ts` (new, pure), `src/gitlab/jira_keys.ts` (`ticketOfBranch`), `src/gitlab/links.ts` (`ticketLink`), `src/ui/app/tree.ts` (new)
- **AC:** 1. The sheets "Reassign", "Can't review" and "Someone else" list the developers who can take the review, the next developer first; never the author and never the current holder. 2. Someone on time off, away, on a team holiday or on a day they do not work cannot be chosen, and the engine refuses such a write (rule 17); the reason is never shown. 3. The reassign notification's buttons are "Reassign to Ben" and "Choose someone". 4. The side panel and the full view read the board again every half minute. 5. The Overview draws an MR under the MR whose source branch is its target, groups the trees by the Jira key of the branch, and shows each MR's state, holder and working time in that state. 6. A ticket is a link only when a Jira address is set by the member (Settings) or the team (`team.json`); the address is checked to start with `http://` or `https://`.
- **Tests:** `queue.test.ts` ("Reassigning when the time has passed", "The Overview"), `views.test.ts`.

### E4b.13 The lifecycle in the Overview

- **Asked for on 30 November 2026** ([UX, section 12.15](ux.md#1215-the-overview-mrs-as-a-tree-under-their-jira-ticket), UC-32 A1).
- **Files:** `src/engine/tree.ts` (`STAGES`, `stageOf`, `stepsOf`; `TreeNode.steps`, `TicketGroup.steps`), `src/ui/app/tree.ts` (`lifeView`), `icons.ts` (`wheel`), `balto.css`
- **AC:** 1. The engine gives five stages in a fixed order, and for each whether it is behind, holds an MR, or is ahead, how many MRs it holds and their most pressing clock; the view decides none of it. 2. A ticket shows the line for all its MRs at every depth. 3. The state of an MR is a button that opens the line for that MR; one is open at a time. 4. The wheel does not turn under "reduce motion", and the line is said in words to a screen reader.
- **Tests:** `queue.test.ts` ("UC-32 A1"), `views.test.ts` ("UC-32 A1"), e2e "X4 Inbox and the Overview".

**Exit:** the two developers of E1 work a day's queue from the side panel. Opening an MR or its changes in GitLab takes one click from every list, and no MR of an archived project is shown. A list that jumped during use is a defect.

## E4c The human in the loop: decisions as rows, the rest as numbers

**Accepted and built on 30 November 2026,** except E4c.6 and parts of E4c.5. [UX, section 13](ux.md#13-the-human-in-the-loop-phase-e4c) holds the layout, the use cases UC-33, UC-34, UC-35 and UC-31 A3, and in 13.7 what was built and what was not.

| Task | What | Tests | State |
|---|---|---|---|
| E4c.1 The queue in the engine | `src/engine/queue.ts`, pure: `queueOf` (the decisions in order, the stages of each scope, what is not the member's move), `byTicket`, `byPressing`, `isDecision`; `Snapshot.queue` | `queue.test.ts` ("UC-33", "UC-34") | Built |
| E4c.2 Home | `src/ui/app/home.ts`, `src/ui/life.ts`: the line of stages as buttons, the scope, "Your next decision" with "Later" (key N), "Then" by ticket (seven, then "Show more"), "Not your move" as numbers | `views.test.ts` ("Home, the human in the loop"), e2e "UC-33 and UC-34" | Built |
| E4c.3 A ticket as one | The message `ticket` (dismiss, restore, snooze) in `service.ts`; one Undo | `queue.test.ts`, `views.test.ts` ("UC-31 A3") | Built |
| E4c.4 The agent tag | `MrView.byAgent` from the reader's `isBot`; the tag on rows and in the Overview | `queue.test.ts`, `views.test.ts` ("UC-35") | Built |
| E4c.5 Popup, Inbox, pill | The popup shows the line of stages | `popup/view.test.ts` | Popup built; Inbox by ticket and the pill's line not built |
| E4c.6 Reminders by ticket | In the dispatcher only (rule 4) | `X4: three reminders of one ticket due together are one, and count once` | Not built |

**Exit:** with sixty open MRs in the stub GitLab, Home shows one decision, at most seven more, and the rest as numbers; no list is longer than the screen until the member asks. **Checked with eleven reviews in the view tests, not with sixty in the stub.**

## EV The same extension in VS Code

**Asked for and built on 1 December 2026.** [In VS Code](vscode.md) is the plan and the record: where each surface goes, the structure, and in its section 9 the tasks V1 to V8 with their tests and what is not built. What it is and what differs from Chrome is specified in [specification, section 11](specification.md#11-in-vs-code); what the member sees, and the proposed use case UC-36, in [UX, section 14](ux.md#14-balto-in-vs-code); how to install it in [Install Balto in VS Code](vscode-install.md). In short: `src/vscode/` is a second shell over the same engine and the same screens; it calls GitLab's REST interface from the workspace with no sign-in and keeps no token; `build.mjs` writes `dist-vscode/` and `balto-vscode.vsix` beside `dist/`.

`npm run verify` is green with it: 418 unit tests in the package and 20 end-to-end tests, 9 of them for the VS Code view; one more, in a real VS Code, runs on request.

Two things changed in the shared code, and nothing in what the Chrome extension does: `ui/transport.ts` is now an interface with Chrome as the default host, and a click on a notification is handled in `engine/note_click.ts` for both hosts.

## E5 Plans, agreement and insights

**Size:** L · **Covers:** UC-22, UC-03, UC-13

- **E5.1 Review plans.** Plans in the lead's file, answers in the partner's. The UC-22 tests of the same commit pass against files.
- **E5.2 Working agreement.** Edit, preview against the last 30 days, publish as a commit, history from the commits. UC-03 E1 and E2 pass. A second admin who publishes at the same time is shown the newer version first.
- **E5.3 Insights.** The 90-day history is read once per browser with visible progress. Percentiles from the same commit. A test fails when any screen or message shows one person's number to another (rule 3).
- **E5.4 The full view's remaining screens,** as [UX, section 8](ux.md#8-x5-full-view).

## E6 Release

**Size:** M

- **E6.1 Failure states.** Reader out of date, an unsupported GitLab version, a team space that cannot be read, a revoked permission: each shows the words of the UX specification and is covered by an end-to-end test.
- **E6.2 Permissions and privacy review.** A person reads the manifest and the list of every request the extension can make.
- **E6.3 Packaging.** As decision N6: the store listing, or the policy file for a forced install.
- **E6.4 Documents.** The amendments of [specification, section 7](specification.md#7-rules-that-change) go into the constitution and AGENTS.md; UC-28 to UC-30 and the changed use cases go into `use-cases.md`; the architecture documents get the new containers. Decision N9 is taken: what happens to the server and the web app.

## 3. Not in this plan

- A phone, in any form.
- Chat messages and any channel other than Chrome's notifications.
- Firefox and Safari.
- Marks on GitLab's MR list (decision N8).
- The Phase 2 and 3 use cases (UC-11, UC-14 to UC-17). They are not built today either; they follow the same approach afterwards.
- Removing or changing the Go server, the web app or the current extension.

## 4. Status of the build

**27 November 2026.** The person directing the work asked for it to be built: "implement extension-next". Phases E1 to E4 are in [`extension-next/`](../../extension-next/README.md), beside the server, which is unchanged (decision N1 stands: decide after real use). The exits of the phases are not passed: each asks for days of use on the team's real GitLab, which has not happened.

### What runs

| Phase | Built | Tested by |
|---|---|---|
| E1 Alone | Package, manifest, build; the core from commit 4978191 with its tests unchanged (154); the GitLab port over the reader of today's extension; sync with the cache; the evaluator; Setup, the popup and the icon | `src/core/**`, `src/gitlab/*.test.ts`, `src/engine/evaluate.test.ts`, `src/engine/service.test.ts`, `src/ui/popup/view.test.ts`, e2e "UC-28 and UC-30" |
| E2 Reminders | The ladder; the dispatcher with the fresh read, working hours, time off, away, review session, daily cap, replace and withdraw; inbox; hours, time off and availability; the digest and the list before the weekend; Settings for notifications | `src/engine/service.test.ts` (dispatcher block), `src/architecture.test.ts` |
| E3 Side panel and writes | The side panel and the full view (one bundle, two widths); the MR card with Commit to a time, Can't review, Snooze, Take it, Set as reviewer, Someone else, Reassign; the pill on the MR page; writes of the reviewer field through the guard, from a GitLab tab with its CSRF token, or with an access token | `src/engine/service.test.ts` (actions block), `src/content/*.test.ts`, `src/engine/http.test.ts`, e2e "UC-07 A1" and "UC-25, UC-05" |
| E4 Team space | Finding spaces by topic; reading both closed files, only the changed blobs; roles from GitLab; creating the space (UC-29); the member file, only one's own; hours moving from the browser to the file on joining; the team's MRs, people and projects; the next developer, the same in every browser; commitments, wrong person, take-over after the target; the reassign offer to the author; tracked projects edited by admins | `src/teamspace/*.test.ts`, `src/engine/evaluate.test.ts` (team block), e2e "UC-29" |
| Reminders and the icon (28 Nov) | Levels from the agreement (on time, due soon, late) on every clock; the "due soon" reminder; the icon red, glowing and pulsing when a watched MR is due soon or late; the system's sound by default; a review asked for while Chrome was closed is told when Balto next reads GitLab; a refused notification no longer stops the others; Settings says whether reminders reach the desktop now | `src/engine/reminders.test.ts`, e2e "X4" (Chrome's own notification API accepts the reminder and the icon frames) |
| Agreement and Settings (28 Nov) | The working agreement as the app's S6 (UC-03): every value in sections, the limit per author with "Review before requesting more" on Home (A1), a response target per project (A2), the check before publishing (E1, E2), "Changes in this draft", the confirm step, and the history read from the commits of `team.json`; "My way of working" without a team; Settings for which notifications appear on the desktop, the system's sound, keep on screen, and the theme | `src/engine/agreement.test.ts`, e2e "UC-03" |

`npm run verify` runs the package's typecheck, lint, 294 unit tests and 7 end-to-end tests in Chromium against the stub GitLab.

### Phase E4b (30 November 2026)

| Task | Built | Tested by |
|---|---|---|
| E4b.1 Archived projects | Both list reads ask for non-archived projects; each project's own `archived` flag is read once a day and on Refresh and is the truth; an MR of an archived project is in no list, no count and no reminder, also when its page is opened; a tracked archived project is not read and Projects says so, with "Stop tracking" for an admin; a record without the flag is "reader out of date" | `src/engine/queue.test.ts` ("Projects archived in GitLab") |
| E4b.2 Links | `src/gitlab/links.ts`; every MR carries its links; one tab per MR; the lint rule refuses GitLab page addresses outside `src/gitlab/` | `src/gitlab/links.test.ts`, `scripts/lint-rules.test.mjs`, e2e "UC-06 A6" |
| E4b.3 Redraw and icons | A redraw keeps scroll, focus, the caret, open details and an open menu; a read that changed nothing redraws nothing; drawn icons replace the text characters | `src/ui/app/views.test.ts` |
| E4b.4 Dismiss | `dismiss` and `restore`, kept in this browser; no reminder, no count; returns when it becomes the member's move anew; pruned when no longer open; "Snoozed" lists what a snooze hides | `queue.test.ts` ("Dismiss") |
| E4b.5 The row | Title link, one next action, details in place, "More" as a menu, "Dismiss"; the card screen and "Back" are gone; `screens.ts` split into `home.ts`, `sheets.ts`, `inbox.ts`, `tree.ts`, `types.ts`, and the row into `ui/row.ts` and `ui/menu.ts` | `views.test.ts`, e2e "UC-07 A1", "UC-06 A6" |
| E4b.6 Sections and Undo | "Snoozed" and "Dismissed" at the end of Home; the undo line for 8 seconds, with "Hand off instead" | `views.test.ts`, e2e "UC-31" |
| E4b.7 Popup and pill | The popup uses the same row, without details; its line names what is snoozed and dismissed; the pill and its card offer Dismiss and Restore | `src/ui/popup/view.test.ts`, `src/content/pill.test.ts` |
| E4b.8 Keys and filter | The keys of UX 12.7 while a row has the focus; the filter above long lists and always in the full view | e2e "UC-31" (X, Z, ↑, ?) |
| E4b.10 The icon | The side panel by default once set up; the popup during Setup, when not signed in, and when chosen in Settings | `queue.test.ts` ("What the toolbar icon opens") |
| E4b.11 Inbox | One entry per MR with the moment's icon, the MR as a link, pills for the state now, and the row's own fast actions; settled entries dimmed; "Only what needs me" | `queue.test.ts` ("The Inbox"), `views.test.ts`, e2e "X4 Inbox" |
| E4b.12 Reassign list and Overview | As the task above | `queue.test.ts`, `views.test.ts`, e2e "X4 Inbox and the Overview" |
| E4b.13 The lifecycle | A line of five stages under each ticket of the Overview, with a wheel and a count where its MRs are; the state of an MR opens that MR's own line | `queue.test.ts`, `views.test.ts` ("UC-32 A1"), e2e "X4 Inbox and the Overview" |

Not done in E4b, and why:

1. **`docs/use-cases.md` is unchanged (E4b.9 AC1).** UC-31, UC-32, UC-06 A6 and the additions to UC-07, UC-09, UC-28 and UC-30 stay in the UX specification, beside UC-28 to UC-30, which are not in `use-cases.md` either: that file describes the server product, and its use cases are checked against the Go tests. They move together at E6.4.
2. **Sections 4 to 8 of the UX specification are not rewritten in place (E4b.9 AC2).** Section 12 says what the extension does and wins where they disagree.
3. **Space does not open the details (UX 12.7):** on a link or a button Space already means "press it". The arrows open and close them.
4. **The prototype is not updated;** it shows the surfaces as they were before E4b.
5. **The Changes and Pipeline addresses are GitLab's own for the latest release, not yet checked on the team's GitLab** (E4b.2 AC4, with E0).
6. **`chrome.sidePanel.setPanelBehavior` with an emptied popup is not covered end to end:** Playwright cannot click the toolbar icon. The unit tests check what Balto asks of Chrome; try it once by hand after loading `dist`.

### Where the build differs from this plan, and why

1. **E0 was not run.** It needs the team's real GitLab. Both ways of E0.1 and E0.2 are built instead: reads go from the service worker with the session; writes go through a GitLab tab with the page's CSRF token, and Settings takes an access token for when the session is refused. If no GitLab tab is open, Balto opens one in the background for the write and closes it. E0 still decides which way stays.
2. **The views are plain TypeScript, not the app's React screens behind a transport (E3.1).** Importing the app's screens needs the transport seam in `app/src/platform/api.ts`, a change to the web app, which section 1 keeps unchanged, and React in the package. The views use the app's tokens and the prototype's components instead. Decide at N1: if extension-next replaces the server, port the screens then.
3. **The cache is `chrome.storage.local`, not IndexedDB.** It holds only open MRs; IndexedDB becomes worth it with the 90-day history of E5.
4. **No parity fixture against the Go core (E1.2 AC3).** The TypeScript core's own tests pass unchanged; the comparison of three recorded MRs with the Go core is still to do.
5. **Reviews assigned are counted from the team's open MRs** for the reviewer pick. A review whose MR was merged this week no longer counts for "this week". Every browser counts the same, so the pick stays the same in every browser (rule 18).
6. **Not built yet:** review plans (UC-22) and Insights (UC-13), which are E5; the agreement's preview against the last 30 days, which needs the history of finished reviews (E5), and telling members what a new version changed (UC-03 step 3; the app does not tell them either); the team calendar grid (Days shows the member's own); the timeline bar on the card; "Hand back" (UC-10): the card says to re-request in GitLab's Reviewers list, until E0.2 AC3 records a request that works; "Track this project" in the popup (it is in Projects); review windows; the general sparring partner; a keyboard shortcut for the side panel.
7. **"Due soon" is a new reminder moment**, asked for by the person directing the work on 28 November 2026 together with the red pulsing icon. It is not in `docs/workflow.md` or UC-09 yet: the proposed text is "When the last quarter of the response target begins (at most one hour), the holder gets one reminder, 'Review due in 1 h'. It counts against the daily cap. A commitment replaces it." It lives in the evaluator of extension-next, not in the core's ladder, so the server's ladder is unchanged.
8. **Opening the side panel from a notification or the page** is tried and, when Chrome refuses it (risk S4), the MR opens in GitLab and its card waits in the side panel.

### Next

1. E0 on the team's GitLab, with `extension-next/dist` loaded unpacked: the session read, the session write through the tab, the token, the team space's permissions.
2. Two developers use "Only my merge requests" for three days (the exit of E1), then a week of reminders (E2).
3. Use phase E4b for a day (its exit), and fold UX section 12 into sections 4 to 8.
4. The items of point 6, then E5 and E6.
