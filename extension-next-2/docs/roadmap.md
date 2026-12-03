# Balto extension-next: roadmap

**Status:** 1 December 2026

What is built, what is not, what a person has to decide, what has not been tried, and what comes next. The phase-by-phase record of how it was built is kept in [docs/extension-next/plan.md](../../docs/extension-next/plan.md).

[Documentation index](README.md)

## 1. Where it stands

Extension-next is built beside the server product, which is unchanged. **Nothing here has been tried on a real GitLab or in a real dev container.** Every test runs against a small GitLab in memory, served over HTTP for the end-to-end tests.

| Built | When | Use cases |
|---|---|---|
| Alone: Setup, the popup, the icon, the core, reading GitLab | 27 November 2026 (phase E1) | UC-28, UC-30, UC-24, UC-04 |
| Reminders: the ladder, the dispatcher, the inbox, hours and time off | 27 and 28 November (E2) | UC-09, UC-12 |
| The side panel, the pill, the first writes to GitLab | 27 November (E3) | UC-06, UC-07, UC-25 |
| The team space: files, roles, the next developer, the agreement | 27 and 28 November (E4) | UC-29, UC-05, UC-03, UC-20, UC-21 |
| The queue reworked: the row, shortcuts to GitLab, Dismiss, archived projects, the Inbox, the Overview | 30 November (E4b) | UC-31, UC-06 A6, UC-30 E1, UC-32 |
| Home around the human in the loop: decisions, stages, tickets, the agent tag | 30 November (E4c) | UC-33, UC-34, UC-35 |
| The same extension in VS Code | 1 December (EV) | UC-36 |
| Claude Code from Chrome | 1 December (EC) | UC-37 |
| Comments on my MRs under the Inbox's filter "Comments" | 3 December | UC-09 A6, UC-24 A9 |
| Several conversations with Claude Code at once, listed with where Claude is working | 1 December | UC-37 A8, A9, E6, E7 |
| The Claude tab as an option in Settings, off until turned on | 2 December | UC-37 A10 |
| Seven defects of the audit fixed, each with a test; four test IDs repaired | 2 December | UC-05 E6, UC-09, UC-28 E6, UC-34 ([traceability, section 4.1](traceability.md#41-defects-found-and-what-became-of-them)) |

State by criterion: [use cases](use-cases.md), and `node extension-next/scripts/spec-coverage.mjs`.

## 2. Not built

| What | Use case | Why not yet |
|---|---|---|
| Review plans: sparring partners and pools | UC-22 | Phase E5. The core has the rules; no screen, no field in the member file |
| Insights, and a 90-day history | UC-13 | Phase E5 |
| The agreement's preview against the last 30 days; telling members what a version changed | UC-03 | Needs the history of finished reviews |
| "Hand back" | UC-10 | Waits for a request that works on the team's GitLab version (S6) |
| The team calendar grid; review windows; "Away until" a date; editing team holidays | UC-12 | — |
| "Track this project" from the popup; a team switcher | UC-21, UC-28 | — |
| Telling admins about "Needs owner" and "reader out of date" | UC-04 E5, UC-24 E2 | — |
| The Inbox by ticket; one reminder for several MRs of a ticket; the line of stages in the pill | UC-33 | The second changes the dispatcher's cap and freshness rules |
| An unsupported GitLab version named at Setup | UC-28 E4 | — |
| Remembering which conversation was shown; sending a prompt into a session open elsewhere itself (A11 sends it to a copy) | UC-37 | The second would mean writing to a session another Claude Code holds |
| Lanes, AI findings, verification after merge | UC-15, UC-16, UC-17 | Not built in the server product either |
| Release: failure states end to end, a permissions and privacy review, packaging | Phase E6 | After N1 |

## 3. Decisions for a person

**Open decisions belong to people.** Do not settle one by implementing an assumption. "Taken by recommendation" means the build went one way so that work could continue; a person can still overrule it.

| # | Decision | Recommendation | State |
|---|---|---|---|
| N1 | Is extension-next the product, or an option beside the server? | Decide after two weeks of real use | **Open.** Everything in [rules, section 6](rules.md#6-amendments-this-would-need) waits for it |
| N2 | How does Chrome authenticate to GitLab: the browser's session only, or an access token the member pastes? | Session first; the token as a fallback | Both built. Open until the spikes (S1, S2) |
| N3 | Where do the team's files live? | A project of their own | Taken by recommendation |
| N4 | One branch, or a protected one for `team.json` and an open one for member files? | Two branches | Taken by recommendation |
| N5 | Does the author confirm every pick? | Yes | Taken by recommendation |
| N6 | How is the Chrome extension installed and updated? | The Chrome Web Store as an unlisted item, or a forced install by policy | Open |
| N7 | May "Urgent" be a GitLab label Balto reads? | Yes, read only | Built |
| N8 | Marks on GitLab's own MR list? | Later, off by default | Open; not built |
| N9 | What happens to the server and the web app? | Keep both until N1 | Open |
| N10 | Is UC-36 accepted as written? | Yes, after reading it | Open |
| N11 | May Balto for VS Code use an address it found, without asking? | Yes, when GitLab named a user there | Built so |
| N12 | Is "the workspace reaches GitLab without a sign-in" the only way in for VS Code? | No: GitLab.com needs a token | Decided on 3 December 2026: a personal access token, typed in VS Code's own box, kept in its secret storage and sent only to its origin (UC-36 A5). Built |
| N13 | Is UC-37, the Claude tab, accepted: a port that listens in VS Code, up to eight Claude Code processes at once, and a connection code that Chrome keeps in clear? The flows A7 to A10 and E6 to E8 were written with the build. Since 2 December the tab is off until the member turns it on (A10); whether it should be on by default is part of this decision | For a person to decide. [Rules, section 4](rules.md#4-rules-the-claude-tab-touches) lists what it touches | **Open** |
| N14 | Where is Balto's data kept in a dev container? | VS Code's folder by default; a mounted volume named in `balto.dataFolder` for teams that rebuild often | Built so |
| N15 | How is the VS Code extension given to the team? | The `.vsix` from this repository until N1 and N6 | Open |
| N16 | Are reminders inside the VS Code window enough? | Accept it; VS Code offers an extension nothing else | Open |
| N17 | Are the proposed use cases UC-28 to UC-32 accepted? | Read them in [use-cases.md](use-cases.md), which now says what the code does | Open |
| N18 | Each row of [traceability, section 4.2](traceability.md#42-built-differently-from-the-text-a-person-saw): is the code right, or the text? And the defects still open: D7, D9 and D10 to D14 | Given per row | **Open.** D1 to D6 and D8 were fixed by recommendation on 2 December; D4 changed how the daily cap behaves |
| N19 | What happens to the code no use case reaches ([traceability, section 3](traceability.md#3-code-that-no-use-case-reaches))? | Keep what review plans and Insights will use; remove the rest | Open |
| N20 | UC-09 A6 and UC-24 A9, comments on my MR: is it right that (a) "my ticket" means an open MR the member wrote, (b) only threads GitLab lets be resolved, started by someone else and not resolved are counted, (c) one Inbox entry per MR when new ones appear, never a notification on the desktop, (d) shown only under the Inbox's filter "Comments", whose number and dot are its own and not the Inbox's, (e) when all are resolved the entries are read and dimmed, not removed, and (f) a dismissed MR makes no entry? | As listed; asked for on 3 December 2026 | Taken by recommendation; built so. Not tried on a real GitLab: whether resolving a thread moves the MR's `updated_at` is assumed |

N13 was numbered twice in the earlier specification; its second use is N14 here, and the later ones moved by one.

Decisions about the screens that were taken by recommendation on 30 November 2026 (Q1 to Q15: what a row's title does, where "Dismissed" is kept, what an inbox entry offers) are recorded with their alternatives in [docs/extension-next/ux.md, section 12.11](../../docs/extension-next/ux.md).

## 4. Risks, and what has not been tried

Each is settled by trying it on the team's real GitLab, with `extension-next/dist` loaded unpacked, before more is built on it.

| # | Risk | If it fails |
|---|---|---|
| S1 | GitLab may refuse a write made with the session and the page's CSRF token | Use a GitLab access token for writes (N2) |
| S2 | The service worker's reads may not carry the session cookie on this GitLab | Read through the content script of an open GitLab tab, or use a token |
| S3 | A Developer may not be allowed to create the project, or to push to the branch `members` | An admin creates the team space and its branch once; Balto says exactly what is missing |
| S4 | Opening the side panel from a click on a notification may be refused by Chrome | The click opens the MR in GitLab; the row waits in the side panel. Built so |
| S5 | Ten browsers reading the same projects may reach GitLab's rate limits | Longer intervals; no detail read for an MR that did not change. The budget has not been measured |
| S6 | Re-requesting a review may have no REST request in the team's GitLab version | "Hand back" stays a line of text |
| S7 | The reader breaks when GitLab is upgraded | "Reader out of date" is shown, nothing is guessed |
| S16 | GitLab may not move an MR's `updated_at` when a thread is resolved, or a comment added (UC-24 A9) | The count of open comments lags until the MR changes otherwise; read the discussions on Refresh too, or when `user_notes_count` moves |
| S8 | The workspace does not in fact reach GitLab without a sign-in | The view says "GitLab did not say who you are." and offers an access token (UC-36 A5) |
| S9 | GitLab accepts reads from the workspace but refuses writes | Reading and reminding work; a click that writes shows GitLab's refusal |
| S10 | The folder of Balto's files is on a file system where a folder lock or change notices do not work | Two windows may read GitLab twice |
| S11 | A found address is a GitLab, but not the team's | The member sets `balto.gitlabUrl` |
| S12 | A member who runs Chrome and VS Code gets each reminder twice | They turn reminders off in one |
| S13 | The addresses of an MR's Changes and Pipeline pages differ on the team's GitLab version | The links are built in one file, `gitlab/links.ts` |
| S14 | VS Code's forwarding of the bridge's port does not survive a reloaded window in a real dev container | Run the command again and paste the new code |
| S15 | Two real Claude Code processes working in one folder at the same time edit the same files, or do not both run | Tried only with a stand-in for Claude Code. Work in one conversation at a time until it is tried |

Not covered by any test: Chrome's side panel opening from the toolbar icon (Playwright cannot click it); the quick pick, the notifications' buttons and the palette commands in a real VS Code; high-contrast themes one by one.

## 5. Next

1. **The spikes on the team's GitLab** (phase E0): the session read from the service worker, the session write through a tab, the token, the team space's permissions, Chrome's surfaces, the reading budget. They decide N2 and confirm N3 and N4.
2. **Decide the defects still open** in [traceability, section 4.1](traceability.md#41-defects-found-and-what-became-of-them): D7, D9 and D10 to D14. Each fix starts with a test named after its use case.
3. **Two developers use "Only my merge requests"** for three days, then a week of reminders. A reminder that was wrong is a defect that blocks the next step.
4. **Add `node extension-next/scripts/spec-coverage.mjs --strict` to `npm run verify`,** and repair the test IDs that remain in [traceability, section 5](traceability.md#5-ids-to-repair).
5. **Give the untested rules a check** ([rules, section 5](rules.md#5-rules-with-no-executable-check)): the message gate first.
6. **Decide N1.** Then the amendments, phase E5 (review plans, Insights) and phase E6 (release).
