# Balto extension-next: use cases

**Status:** as built on 1 December 2026 · not yet tried on a real GitLab ([roadmap](roadmap.md))
**Read first:** [product](product.md), [glossary](glossary.md), [rules](rules.md). The screens are in the [UX specification](ux.md); the design is in the [architecture](architecture/README.md).

This document says what people do with Balto extension-next and how it behaves, including alternative flows and errors. **Every behaviour has an ID, and every change names the IDs it implements.** A test is named after the ID it proves: `it('UC-31 A2: asked to review after dismissing, it returns', …)`.

## How to read this document

Each use case has a main flow, alternative flows (A), errors (E), and a table of **acceptance criteria**. A criterion is one observable statement, with the test that proves it and its state.

| State | Meaning |
|---|---|
| **Proven** | Built, and at least one test names this ID |
| **Untested** | Built, and no test names this ID. A change here needs its test first |
| **Partly** | Built in part. The criterion says what is missing |
| **Differs** | Built, but not as the text a person accepted or was shown. The criterion says what the code does; [traceability, section 4](traceability.md#4-where-code-and-specification-disagree) says what a person has to decide |
| **Not built** | Specified, and no code |

- **The text describes the code.** Where the earlier proposal promised more, the criterion is "Partly", "Differs" or "Not built", never silently "Proven".
- **IDs up to UC-27 are those of the server product** ([docs/use-cases.md](../../docs/use-cases.md)) and keep their meaning. Their text here is how extension-next holds them, which is often less: there is no server.
- **IDs from UC-28 are extension-next's own.** UC-33, UC-34 and UC-35 were accepted by the person directing the work on 30 November 2026. The others were written with the build and are **proposed**: a person still has to accept or correct them ([roadmap, decisions](roadmap.md#3-decisions-for-a-person)).
- **Tests are quoted by title.** `e2e` means a Playwright test in `e2e/`; everything else is a unit test under `src/`. To list every criterion and whether a test names it, run `node extension-next/scripts/spec-coverage.mjs`.

## 1. Actors and systems

| Actor | Kind | What they want |
|---|---|---|
| **Reviewer** | Person | Know what to review next, and review it without being interrupted all day |
| **Author** | Person | Get an MR merged without chasing people. For an MR opened by a bot account, the author is the **accountable human**: the first assignee who is a person |
| **Team admin** | Person | A Maintainer or Owner of the team space in GitLab. Publishes the working agreement and chooses the tracked projects |
| **Timer** | Balto itself | The host's alarms: read my MRs every 2 minutes, read the team every 5, look for due reminders every minute |
| **GitLab** | External system | GitLab.com, or the company's own GitLab. The only backend |
| **Jira** | External system | The company's own Jira. Balto links to it and never reads it |
| **Claude Code** | External software | The member's own agent in their workspace (UC-37 only) |

Every member is both an author and a reviewer. There is no Balto account: a member is whoever GitLab names.

## 2. MR lifecycle: who holds the MR

The state and the holder are derived from GitLab at every read, by the pure core (`src/core/timeline/derive_state.ts`), with the times GitLab recorded. Nothing about an MR is stored as a record.

```mermaid
stateDiagram-v2
    state "Draft" as Draft
    state "Checks running" as Checks
    state "Needs reviewer" as NeedsReviewer
    state "Waiting for review" as WaitingReview
    state "With the author" as WithAuthor
    state "Ready to merge" as Ready

    [*] --> Draft
    [*] --> Checks: opened as ready
    Draft --> Checks: marked ready
    Checks --> WithAuthor: pipeline failed
    Checks --> NeedsReviewer: pipeline passed, no reviewer
    Checks --> WaitingReview: pipeline passed, reviewer set
    NeedsReviewer --> WaitingReview: reviewer set in GitLab
    WaitingReview --> WaitingReview: reviewer replaced
    WaitingReview --> WithAuthor: changes requested or comments submitted
    WaitingReview --> Ready: every required approval given
    WithAuthor --> WaitingReview: review re-requested in GitLab
    Ready --> WithAuthor: pipeline failed or merge conflict
    Ready --> WaitingReview: approvals removed by a push
    Ready --> [*]: merged
    Draft --> [*]: closed
```

| State | Holder | Clock | Stage on Home | What Balto does |
|---|---|---|---|---|
| Draft | The author | None | Draft | Counts it. No reminder. Not a decision |
| Checks running | The pipeline | None | Pipeline | Counts it |
| Needs reviewer | Nobody | Working time since it became ready | Review | Tells the author; in a team, suggests the next developer (UC-05) |
| Waiting for review | Each reviewer whose approval is still needed | The response target, in that reviewer's working hours | Review | Lists it as the reviewer's decision, reminds (UC-09) |
| With the author | The author | Working time since it came back | Author | Lists it as the author's decision |
| Ready to merge | The author | Working time since the last approval | Ready | Tells the author. Balto never merges |
| Merged, Closed | — | — | — | Leaves every list at the next read |

Rules that apply everywhere:

- **Time is working time, in Bern time** (`Europe/Zurich`). A clock counts only inside its holder's working hours, less time off, team holidays and "away".
- **Three levels colour every clock:** on time, due soon, late. **Due soon** is the last quarter of the response target, at most 60 minutes and at least 5: a 4-hour target is due soon in its last hour. A reviewer's own commitment replaces the target for them (UC-07 A1).
- **A person who is not in the team space** is counted Monday to Friday, 09:00 to 17:00. A team member without a member file is counted Monday to Friday, 08:00 to 17:00.
- **The accountable human** is the author, or for an MR opened by a bot account the first assignee who is a person. With neither, the holder is "nobody".
- **Named reviewers** are the reviewers GitLab shows who are not bot accounts.
- The server product's "automated checks" are the pipeline only here: no AI findings and no evidence block are read into a state. Lanes and verification after merge are not built.

## 3. Catalogue

| ID | Use case | Primary actor | Chrome | VS Code | Accepted | State |
|---|---|---|---|---|---|---|
| [UC-28](#uc-28-set-up-balto-in-this-browser) | Set up Balto in this browser | Any member | Yes | Replaced by UC-36 | Proposed | Built, E4 not built |
| [UC-36](#uc-36-use-balto-in-vs-code) | Use Balto in VS Code | Any member | — | Yes | Proposed | Built |
| [UC-29](#uc-29-create-or-find-the-team-space) | Create or find the team space | Team admin | Yes | Yes | Proposed | Built, partly |
| [UC-30](#uc-30-use-balto-alone) | Use Balto alone | Any member | Yes | Yes | Proposed | Built |
| [UC-24](#uc-24-read-merge-requests-from-gitlab) | Read merge requests from GitLab | Timer | Yes | Yes | Inherited, changed | Built |
| [UC-04](#uc-04-derive-the-state-and-the-holder-of-an-mr) | Derive the state and the holder of an MR | Timer | Yes | Yes | Inherited, changed | Built |
| [UC-35](#uc-35-tell-an-agents-mr-from-a-persons) | Tell an agent's MR from a person's | Any member | Yes | Yes | Accepted | Built |
| [UC-12](#uc-12-set-working-hours-time-off-and-availability) | Set working hours, time off and availability | Any member | Yes | Yes | Inherited, changed | Built, partly |
| [UC-03](#uc-03-define-the-working-agreement) | Define the working agreement | Team admin | Yes | Yes | Inherited, changed | Built, partly |
| [UC-20](#uc-20-see-the-team) | See the team | Any member | Yes | Yes | Inherited, changed | Built |
| [UC-21](#uc-21-track-projects) | Track projects | Team admin | Yes | Yes | Inherited, changed | Built, partly |
| [UC-33](#uc-33-work-my-decisions-one-at-a-time) | Work my decisions one at a time | Any member | Yes | Yes | Accepted | Built |
| [UC-34](#uc-34-see-every-open-mr-by-stage) | See every open MR by stage | Any member | Yes | Yes | Accepted | Built |
| [UC-06](#uc-06-review-take-and-open-in-gitlab) | Review, take, and open in GitLab | Reviewer | Yes | Yes | Inherited, changed | Built |
| [UC-07](#uc-07-commit-to-a-time-hand-off-or-snooze) | Commit to a time, hand off, or snooze | Reviewer | Yes | Yes | Inherited, changed | Built, partly |
| [UC-31](#uc-31-dismiss-an-mr-from-my-lists) | Dismiss an MR from my lists | Any member | Yes | Yes | Proposed | Built |
| [UC-05](#uc-05-suggest-the-next-developer) | Suggest the next developer | Author | Yes | Yes | Inherited, changed | Built, partly |
| [UC-25](#uc-25-act-from-the-mr-page-in-gitlab) | Act from the MR page in GitLab | Author, Reviewer | Yes | As UC-36 A3 | Inherited, changed | Built, partly |
| [UC-08](#uc-08-see-what-blocks-my-mrs) | See what blocks my MRs | Author | Yes | Yes | Inherited, changed | Built, partly |
| [UC-09](#uc-09-remind-and-escalate) | Remind and escalate | Timer | Yes | Yes | Inherited, changed | Built, partly |
| [UC-10](#uc-10-hand-an-mr-back-after-changes) | Hand an MR back after changes | Author | Yes | Yes | Inherited, changed | Partly |
| [UC-11](#uc-11-land-an-approved-mr) | Land an approved MR | Author | Yes | Yes | Inherited, changed | Partly |
| [UC-32](#uc-32-see-my-merge-requests-as-a-tree) | See my merge requests as a tree | Any member | Yes | Yes | Proposed | Built |
| [UC-37](#uc-37-ask-claude-code-from-chrome) | Ask Claude Code from Chrome | Any member | Yes | The other end | Proposed | Built |

**Not built, and not in this document as a use case:** review plans (UC-22), team health and Insights (UC-13), Jira context beyond a link (UC-14), lanes (UC-15), AI findings (UC-16), verification after merge (UC-17). **Gone, because there is no server:** join links (UC-02, UC-19), creating a team in Balto (UC-18, replaced by UC-29), API tokens (UC-23), adding an MR by hand (UC-26), returning to a team on a device (UC-27). The table of what happened to each of the server product's use cases is in [product, section 5](product.md#5-what-happened-to-each-use-case-of-the-server-product).

## 4. Getting started

### UC-28 Set up Balto in this browser

- **Actor:** any member · **Trigger:** the first click on Balto's icon after installing · **Host:** Chrome
- **Why:** Balto cannot know the GitLab address or the member. It asks for nothing that GitLab or Chrome can tell it.

**Main flow**

1. On a GitLab page, the popup names the page's address and offers "Use this GitLab". On another page it says "Open your GitLab, then click the icon again." A page is GitLab by what it states about itself, never by its host name.
2. Chrome asks to allow the extension on exactly that address. The member allows it. Balto registers its content script for that address and no other.
3. Balto asks GitLab who is signed in and greets them by name.
4. Balto lists the team spaces the member belongs to, found by their topic. The member picks one, or "Only my merge requests" (UC-30).
5. The popup says Balto is ready and that the icon now opens the side panel, with "Open the side panel". The member's working hours start as Monday to Friday, 08:00 to 17:00.

**Alternative flows**

- **A1 The member prefers the popup.** In Settings, "The Balto icon opens": the side panel, or the popup. The choice is kept in this browser.
- **A2 Switch team.** "Switch team" in Settings goes back to step 4 and keeps the member's own MRs.
- **A3 Forget everything in this browser.** After a yes, Balto empties its storage and removes its script from GitLab's pages. The icon opens the popup again, for Setup.
- **A4 A GitLab access token.** When GitLab refuses the session, the member pastes an access token in Settings. It is kept in this browser's extension storage, is sent only from the service worker, and never reaches a page ([rules](rules.md), R20). Allowing another address drops it.

**Errors**

- **E1 Not signed in to GitLab.** "Sign in to GitLab, then reopen this." The icon opens the popup, whatever the setting.
- **E2 The member refuses Chrome's question.** Nothing is read. "Balto is off for this address. Click Use this GitLab to be asked again."
- **E3 The page is not GitLab.** As step 1.
- **E4 The GitLab version is not supported.** *Not built:* Balto reads the version and shows it when a read fails, and compares it with nothing.
- **E5 Chrome no longer allows the address.** Setup asks again: "Chrome no longer allows Balto on …" with "Use this GitLab".
- **E6 Another person signs in to GitLab in this browser.** Balto goes back to step 3 and starts clean: the first person's MRs, team, inbox, snoozes, dismissals, review session and locally kept hours are forgotten, and their notifications on screen are withdrawn.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-28 | Allowed, recognised by the GitLab sign-in, then "Only my merge requests": the popup shows what waits on the member | `engine/service.test.ts` "UC-28: allow, recognised by the GitLab sign-in, then Only my merge requests"; e2e "UC-28 and UC-30: set up alone, then the popup shows what waits on me" | Proven |
| UC-28 step 1 | On a GitLab page the popup names its address; elsewhere it says to open GitLab | `ui/popup/view.test.ts` "step 1 on a GitLab page names its address; elsewhere it says to open GitLab"; `content/detect.test.ts` "UC-01 E1: never decides by host name: a GitLab page on any host is GitLab" | Proven |
| UC-28 step 1 | GitLab.com is a GitLab like any other: its page states it and the address is its own | `content/detect.test.ts` "UC-01 E1: GitLab.com is a GitLab like any other: …" | Proven |
| UC-24 | Every list Balto asks GitLab for is the member's own, never one of the whole installation (GitLab.com) | `engine/service.test.ts` "GitLab.com: every list Balto asks GitLab for is the member's own, never one of the whole installation" | Proven |
| UC-28 step 3 | Balto reads who is signed in, and nobody when nobody is | `gitlab/api.test.ts` "UC-28 step 3: reads who is signed in, and null when nobody is" | Proven |
| UC-28 step 4 | Team spaces are found by the topic `balto-team`, only among the member's projects | `gitlab/api.test.ts` "UC-28 step 4: finds the team spaces by their topic, only for members" | Proven |
| UC-28 step 5 | After Setup the popup says that the icon now opens the side panel, and the icon does | `ui/popup/view.test.ts` "UC-28 step 5: after Setup it says that the icon now opens the side panel"; `engine/queue.test.ts` "UC-28: once set up, the icon opens the side panel" | Proven |
| UC-28 A1 | With "The popup" chosen, the icon opens the popup; Settings says which side is Chrome's choice | `engine/queue.test.ts` "UC-28 A1: with the popup chosen in Settings, the icon opens the popup"; `ui/app/views.test.ts` "UC-28 A1: Settings offers what the Balto icon opens, and says which side is Chrome's choice" | Proven |
| UC-28 A2 | "Switch team" returns to step 4 and keeps the member's own MRs | `engine/service.test.ts` "Switch team goes back to Setup's step 3 and keeps my own MRs" (names no ID) | Untested |
| UC-28 A3 | "Forget everything" empties the storage, removes the page script, and the icon opens the popup again | `engine/service.test.ts` "E1.4 AC4: Forget everything empties the storage and removes the page script"; `engine/queue.test.ts` "Forget everything: the icon opens the popup again, for Setup" (name no ID) | Untested |
| UC-28 A4 | A token is for one GitLab: allowing another address drops it | `engine/service.test.ts` "UC-28 A4: a token is for one GitLab: allowing another address drops it, the same address keeps it" | Proven |
| UC-28 A4 | With a token, a read carries the token and no cookie; the token is in no page's code | `engine/http.test.ts` "reads with the session cookie; with a token, with the token only"; `architecture.test.ts` "rule 20: the token never reaches a web page" | Untested |
| UC-28 E1 | Not signed in: Setup says so, and the icon opens the popup | `engine/service.test.ts` "UC-28 E1: not signed in to GitLab"; `engine/queue.test.ts` "UC-28 E1: not signed in, the icon opens the popup" | Proven |
| UC-28 E2 | Refused by Chrome: nothing is read and the popup says so | `ui/popup/view.test.ts` "UC-28 E2: refused by Chrome, nothing is read and the popup says so" | Proven |
| UC-28 E3 | A page that is not GitLab is not offered | `content/detect.test.ts` "UC-01 E1: a page that is neither gives null, whatever its address says" | Untested |
| UC-28 E4 | An unsupported GitLab version is named and nothing is read | — | Not built |
| UC-28 E5 | When Chrome no longer allows the address, Setup asks again | `engine/service.test.ts` "UX section 4: when Chrome no longer allows the address, Setup asks again" (names no ID) | Untested |
| UC-28 E6 | Another GitLab user in this browser starts clean: the first user's inbox, snoozes, dismissals and hours are forgotten. *The moment Balto "began to watch" is still the first user's, so the second user can be told about reviews that already waited* | `engine/service.test.ts` "UC-28 E6: another GitLab user in this browser starts clean: the first user's inbox, snoozes, dismissals and hours are forgotten" | Partly |

### UC-36 Use Balto in VS Code

- **Actor:** any member, in a workspace or dev container that reaches the team's GitLab without a sign-in, or with a personal access token (GitLab.com, or a GitLab that asks for a sign-in) · **Trigger:** VS Code opens the workspace · **Host:** VS Code
- **Precondition:** the workspace is trusted, and a request from it to GitLab's `/api/v4/user` names the member, without a sign-in or with the member's token (A5). Balto sends no cookie and no password.

**Main flow**

1. Balto finds the GitLab address: the setting `balto.gitlabUrl`, else the environment variables `BALTO_GITLAB_URL`, `GITLAB_URL`, `GITLAB_HOST`, `CI_SERVER_URL`, else the git remotes of the workspace's folders. An address from the environment or a remote is used when GitLab names a user there. When none does, the first that answers as a GitLab asking for a sign-in (401) is used, and A5 follows: a workspace cloned from GitLab.com is found this way.
2. Balto asks GitLab who the member is, and GitLab answers.
3. The member chooses their team or "Only my merge requests", once.
4. From then on the Balto view, the status bar and VS Code's notifications show and do what the side panel, the toolbar icon and the notifications do in Chrome.

**Alternative flows**

- **A1 No address is found.** The view asks "Where is your GitLab?" and takes what the member types.
- **A2 GitLab names no user.** The view says "GitLab did not say who you are." and offers "Try again" and an access token (A5). Nothing is guessed and no merge request is shown.
- **A3 The branch that is checked out has an open MR that Balto shows.** A status bar item says whose move it is, and a click opens its row. A branch name that several MRs share counts only for the MR of the folder's own project.
- **A4 Several VS Code windows.** GitLab is read once and each reminder is shown once, not once per window.
- **A5 GitLab.com, or a GitLab that asks for a sign-in.** A2's view also offers "Use an access token…". VS Code's own box asks for a personal access token with the scope api. Balto checks it with GitLab, VS Code keeps it in its secret storage for that address, and Setup goes on at step 3. Settings says where the token is kept, with "Use another token…" and "Remove the token". "Forget everything" deletes it too. *Decided on 3 December 2026, amending rule R20 (N12).*

**Errors**

- **E1 The address does not answer as GitLab.** It is refused in those words and not kept. An address that cannot be reached is refused too.
- **E2 GitLab refuses the token.** "… did not accept this token. Check that it is active and has the scope api." The token is not kept.

**Rules**

- The setting `balto.gitlabUrl` is the member's own word: it is used as it is, without the check of step 1, and replaces an address Balto found or the member typed, within 30 seconds.
- A typed address that answers as GitLab but names no user is kept, and A2 follows, offering A5.
- The token is typed only into VS Code's own box, with the text hidden, never into the view. It is checked with GitLab before it is kept; it is kept in VS Code's secret storage with the origin it was given for, never in Balto's files, and sent only to that origin, so a setting, environment or remote naming another address never receives it ([rules](rules.md), R20).
- From the workspace Balto reads only `.git` (the folder, or the file a worktree has in its place), `HEAD`, `commondir` and `config`. It runs no `git` program.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-36 step 1 | The setting wins over the environment, and the environment over the git remote | `vscode/host.test.ts` "UC-36 step 1: the setting wins over the environment, and the environment over the git remote"; `vscode/detect.test.ts` | Proven |
| UC-36 step 2 | The address is found in the git remote and GitLab says who the member is, with no click and no token | `vscode/host.test.ts` "UC-36 steps 1 and 2: …"; e2e "UC-36: the view starts at "Your team": the address came from the git remote, GitLab named the member, nothing was typed" | Proven |
| UC-36 step 3 | The team is the only thing asked | `vscode/view.test.ts` "step 3: the team is the only thing asked: the member is greeted by name, and chooses" | Proven |
| UC-36 step 4 | After the choice the status bar counts what waits on the member; the same screens are shown; no screen names Chrome or a browser | `vscode/host.test.ts` "UC-36 step 3 and 4: …"; `vscode/view.test.ts` "no screen names Chrome or a browser"; e2e "X0 and X3: the status bar counts what waits on the member and names the MR of the branch that is checked out" | Proven |
| UC-36 A1 | With no address, or a remote that is not GitLab, the view asks for it and sends what was typed | `vscode/host.test.ts` "UC-36 A1: …"; `vscode/view.test.ts` "A1: no address was found: …" | Proven |
| UC-36 A2 | With no user named, the view says so, guesses nothing, and "Try again" asks again | `vscode/host.test.ts` "UC-36 A2: …"; `vscode/view.test.ts` "A2: GitLab names no user: …" | Proven |
| UC-36 A3 | The status bar names the MR of the branch that is checked out; another branch, or the same name in another project, shows nothing | `vscode/host.test.ts` "UC-36 A3: …" (two tests) | Proven |
| UC-36 A4 | Two windows on the same data read GitLab once and show a reminder once | `vscode/host.test.ts` "UC-36 A4: two windows on the same data read GitLab once and show a reminder once"; `vscode/store.test.ts` "UC-36 A4: what another window wrote is heard here" | Proven |
| UC-36 E1 | An address that does not answer as GitLab is refused and not kept | `vscode/host.test.ts` "UC-36 E1: an address that does not answer as GitLab is refused and not kept" | Proven |
| UC-36 A5 | The remote's GitLab asks for a sign-in: Setup asks for a token; the token typed in VS Code's own box is checked, kept in its secret storage for that address, and sent only there; the view has no field for it | `vscode/host.test.ts` "UC-36 A5: the remote asks for a sign-in: …"; `vscode/view.test.ts` "UC-36 A5: GitLab.com, or a GitLab that asks for a sign-in: …" | Proven |
| UC-36 A5 | Settings says where the token is kept and offers to replace or remove it; "Remove" and "Forget everything" delete it | `vscode/view.test.ts` "UC-36 A5: Settings with a token …"; `vscode/host.test.ts` "UC-36 A5: "Remove" and "Forget everything" delete the token …" | Proven |
| UC-36 E2 | A token GitLab refuses is not kept, and closing the box changes nothing | `vscode/host.test.ts` "UC-36 E2: a token GitLab refuses is not kept, and closing the box changes nothing" | Proven |
| rule 20 | With no token kept, no request carries a token, a cookie or a CSRF token; a message from the view that carries a token is refused; a token kept for one address is never sent to another | `vscode/host.test.ts` "rule 20: the view cannot give Balto a token, so none is ever in its files", "rule 20: a token kept for one address is never sent to another, also when the setting names it"; e2e "rule 20: with no token kept, …" | Proven |

### UC-29 Create or find the team space

- **Actor:** a team admin · **Trigger:** "Set up a team space" in Setup, Settings or More
- **Why:** a team is a GitLab project. Whoever is a member of it is in the team; its Maintainers and Owners are the admins.

**Main flow**

1. The admin picks a GitLab group in which they are at least Maintainer, and types the team's name.
2. Balto creates a private project in that group, at the path `balto-team`, named after the team and carrying the topic `balto-team`. It commits `team.json` to the default branch and creates the branch `members`. It says what it created.
3. The admin ticks the group's projects the team tracks.
4. Balto says what to tell the team: add your teammates to the project in GitLab; their Balto finds it by itself.

**Alternative flows**

- **A1 The space exists already.** The screen says "You already belong to … Choose it in Settings, Switch team."

**Errors**

- **E1 The admin may not create a project in that group.** Balto says which permission is missing. If the project was created and a later step failed, Balto says what it did create.
- **E2 A member cannot push to the branch `members`.** Saving their hours is refused with the GitLab role that is missing.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-29 | An admin creates the team space from the full view | e2e "UC-29: an admin creates the team space from the full view"; e2e "X5 and UC-29: the full view is an editor tab; an admin creates the team space with no page of GitLab in between" | Proven |
| UC-29 step 2 | The project has the path `balto-team`, `team.json`, the branch `members` and the topic; Balto says what it created | `teamspace/space.test.ts` "UC-29 step 2: creates balto-team with team.json, the branch members and the topic, and says what it created" | Proven |
| UC-29 A1 | A member of an existing space is told to choose it under "Switch team". *The proposal said Balto "offers to open it"* | — | Differs |
| UC-29 E1 | An admin who may not create a project is told which permission is missing. *"Use an existing project" is not built* | `teamspace/space.test.ts` "UC-29 E1: an admin who may not create a project is told which permission is missing" | Partly |
| UC-29 E2 | A member who cannot push to `members` is told which role is missing | — | Untested |

### UC-30 Use Balto alone

- **Actor:** any member · **Trigger:** "Only my merge requests" in Setup

**Main flow**

1. Balto shows the open MRs where the member is a reviewer or the author, in every project they can see that is not archived.
2. It reminds the member by "My way of working": a response target of 4 working hours, an escalation buffer of 2, at most 3 reminders a day, the digest at 09:00, the list before the weekend at 15:00, and the label `urgent`. The member can change each value; they are checked like a team's agreement.
3. Hours, time off, availability and these values are kept in this browser or this VS Code.

**Alternative flows**

- **A1 The member joins a team later.** When they have no member file yet and may push to `members`, the hours, time off and availability kept here are written to their member file. The team's agreement replaces "My way of working".

**Errors**

- **E1 A project is archived in GitLab.** Its MRs can be neither merged nor closed, so nobody has a move: Balto does not show, count or remind about them, also when the MR's page is open. The project's own record is the truth; it is asked once a day and on "Refresh". A record that does not say whether the project is archived is "reader out of date", and nothing is guessed. Unarchived, its MRs are back at the next read.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-30 | Alone, the member's own open MRs are shown with their clocks; there is no suggestion and no team list | `engine/evaluate.test.ts` "my own MR without a reviewer is mine to move, with no suggestion when alone"; e2e "UC-28 and UC-30: …" | Proven |
| UC-30 step 2 | "My way of working" replaces the defaults, is checked, and sets the clock and the cap; a team's agreement replaces it | `engine/agreement.test.ts` "UC-30 step 2: alone, my way of working replaces the defaults; a team's agreement replaces mine"; "is kept in this browser, checked, and sets the clock and the cap" | Proven |
| UC-30 A1 | On joining a team, local hours are written to the member file when the member has none. *They are moved without asking; the proposal said "offered"* | — | Differs |
| UC-30 E1 | An MR of an archived project is not shown, counted or reminded about; the project is asked once a day and on Refresh; a record without the flag is reader out of date | `engine/queue.test.ts`, six tests titled "UC-30 E1: …" | Proven |

## 5. Knowing whose move it is

### UC-24 Read merge requests from GitLab

- **Actor:** the Timer, for the member · **Trigger:** an alarm, the member's "Refresh", or an MR page the member opens
- **Precondition:** Setup is done, and the address is still allowed.

**Main flow**

1. Every 2 minutes Balto asks GitLab who the member is and lists the open MRs where they review or are the author, in projects that are not archived.
2. For each MR whose `updated_at` changed since the last read, Balto reads it in full: its state, draft flag, people, each reviewer's review state, approvals, pipeline, labels, branches, and the time of each step from the system notes.
3. In a team, every 5 minutes Balto reads the team space (only the files whose content changed), its members and their roles, and the open MRs of each tracked project.
4. The result is kept as a cache in this browser or this VS Code. It can be deleted at any time and is rebuilt from GitLab.
5. Every view says where its data is from: "Read from gitlab.company.com 2 min ago", with "Refresh".

**Alternative flows**

- **A1 An MR page is opened** (Chrome). The content script tells the service worker, which reads that MR at once. An MR Balto did not know is added only when the member is its author or a reviewer and it is open.
- **A4 Refresh.** Balto reads now, and asks again whether each project is archived.
- **A8 Nothing changed.** An MR whose `updated_at` is the one in the cache is not read again.
- **A9 The member's own MR changed** (proposed 3 December 2026, for UC-09 A6). For each open MR the member wrote, Balto reads its discussions (`GET …/merge_requests/:iid/discussions`, in pages of 100), but only when the MR's `updated_at` moved since its discussions were last read: an MR nobody touched costs no request. From each thread that GitLab lets be resolved and that a person started, Balto keeps its id and whether it is resolved, and only for threads someone other than the member started. A system note and a plain comment cannot be resolved and are not kept. *Assumed, not tried:* that GitLab moves an MR's `updated_at` when a comment is added and when a thread is resolved. If it does not, the number is right only at the MR's next change.

**Errors**

- **E1 The member is not signed in to GitLab.** Nothing is read. The views say so, and the icon opens the popup.
- **E2 GitLab's answer lacks what the reader needs.** The read fails as "reader out of date", with what was missing and the GitLab version. Nothing is guessed.
- **E3 GitLab cannot be reached, or slows the requests.** The cache is kept, the views show "GitLab cannot be reached. Showing what was read 25 min ago.", and no reminder is sent meanwhile.
- **E5 The page is on another address.** The content script is not there, and nothing is read.
- **E7 The member cannot see an MR.** Balto does not learn about it.

**What is never read or kept:** diffs, file contents outside the team space, and the text of comments and descriptions. The MR's description and its notes arrive inside GitLab's answers; from the description Balto keeps only the Jira keys, from a note only its kind, author and time, and from a discussion only its id, who started it and whether it is resolved, and only the first two past the reader ([rules](rules.md), R2).

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-24 | The member's MRs are the open ones where they review or wrote it; every read is a GET under `/api/v4` | `gitlab/api.test.ts` "E1.3 AC2: …", "E1.3 AC4: only GET under /api/v4 is sent to read"; `gitlab/rest_reader.test.ts` "only reads: every request is a GET to /api/v4" | Proven |
| UC-24 step 1 | The timers are 2 minutes for the member's MRs, 5 for the team and 1 for reminders | VS Code only: `vscode/host.test.ts` "the timers: each runs when its minutes have passed since it last ran in any window" | Untested |
| UC-24 step 3 | Both files and the roles are read; a file is read again only when its blob changed; a file that breaks its schema is ignored and named | `teamspace/space.test.ts` "E4.1: …", "E4.1 AC2: …" | Untested |
| UC-24 A1 | An MR page is read in full into an observation with GitLab's own times | `gitlab/rest_reader.test.ts` "UC-24 A1: reads MR 7900 of the latest GitLab"; `gitlab/gitlab_url.test.ts` "UC-24 A1: an MR page, with a nested group and a tab of the MR" | Proven |
| UC-24 A8 | An MR unchanged since its last read is not read again | `gitlab/rest_reader.test.ts` "UC-24 A8: …" (the reader's overview path; the sync's own skip has no test) | Partly |
| UC-24 A9 | The discussions of the member's own open MRs are read, only when the MR's `updated_at` moved, and every read is a GET; the guard refuses starting, answering or resolving a discussion. The port returns only threads that can be resolved and that a person started, as id, who started it and whether resolved; a note that does not say whether it can be resolved, or is, is `reader_out_of_date`, and nothing is counted for that MR. *Not tried on a real GitLab: that a comment and a resolved thread move `updated_at` (risk S16)* | `engine/service.test.ts` "UC-24 A9: the threads are read only for my own open MRs, and again only when GitLab's updated_at moved", "UC-24 A9: an answer that lacks a field is reader out of date, and nothing is counted for that MR"; `gitlab/api.test.ts` three tests titled "UC-24 A9: …"; `gitlab/guard.test.ts` "UC-24 A9: reading the discussions of an MR is allowed; starting, answering or resolving one is not" | Proven |
| UC-24 E1 | Not signed in gives `not_signed_in` | `gitlab/rest_reader.test.ts` "UC-24 E1: gives not_signed_in, and currentUser is null" | Proven |
| UC-24 E2 | A missing or unknown field gives `reader_out_of_date`, never a guessed value | `gitlab/rest_reader.test.ts` four tests titled "UC-24 E2: …" | Proven |
| UC-24 E3 | Unreachable GitLab keeps the cache and records since when | `engine/service.test.ts` "E1.4 AC3: unreachable GitLab keeps the cache and records since when"; `ui/popup/view.test.ts` "GitLab cannot be reached: the rows are dimmed under the moment of the last read" | Untested |
| UC-24 E5 | Another address, another scheme and other pages are not GitLab pages of the team | `gitlab/gitlab_url.test.ts` "UC-24 E5: …" | Proven |
| UC-24 E7 | An MR the member cannot see gives `not_visible` | `gitlab/rest_reader.test.ts` "UC-24 E7: …" | Proven |
| UC-24 rules | No description text and no comment text is in what the reader returns or in what is stored; no request reads code | `gitlab/rest_reader.test.ts` "UC-24: no description text and no comment text is in the observation"; `gitlab/guard.test.ts` "allows GET under /api/v4 and nothing that reads code"; `engine/service.test.ts` "rule 2: no comment text reaches storage, only the ids of threads and whether each is resolved"; e2e "UC-09 A6: …" | Proven |

### UC-04 Derive the state and the holder of an MR

- **Actor:** the Timer · **Trigger:** a read of GitLab, or a look at a view

**Main flow**

1. For each open MR in the cache, the evaluator hands the pure core what GitLab said, the member's commitments from the member files, the working hours of everyone involved, and the time.
2. The core works out the state and the holder by the rules of [section 2](#2-mr-lifecycle-who-holds-the-mr), placing each step at the time GitLab recorded for it.
3. The evaluator adds the clock, its level, the round, and the actions this member may take now.
4. The same data gives the same answer in every member's browser.

**Alternative flows**

- **A1 A draft.** No clock, no reminder, not a decision.
- **A2 An MR opened by a bot account.** The accountable human is the first assignee who is a person (UC-35).
- **A3 Someone who is not in the team space.** Their time is counted Monday to Friday, 09:00 to 17:00, Bern time.
- **A4 A change seen late.** The step is placed at GitLab's own time. A reminder whose moment passed before Balto first read an MR that was already waiting is not told afterwards. A review asked for while the host was closed is told when Balto next reads GitLab.

**Errors**

- **E5 An MR opened by a bot with no assignee who is a person.** The holder is "nobody". *An admin is not told: "Needs owner" is not built.*

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-04 | A review asked of the member waits on them, with its clock in their working hours; past the target the clock says by how much | `engine/evaluate.test.ts` "UC-04: a review asked of me waits on me, with its clock in my working hours", "UC-04: past the target the clock says by how much" | Proven |
| UC-04 step 2 | The eleven rows of the holder rule, first match wins; each step is placed at GitLab's time | `core/timeline/derive_state.test.ts` "UC-04 row 1 … row 11"; `gitlab/rest_reader.test.ts` "UC-04: places each step at the time GitLab recorded it" | Proven |
| UC-04 step 4 | Two browsers with the same data name the same person, whatever order they read it in | `engine/evaluate.test.ts` "E4.5 AC2: two browsers with the same data name the same person, whatever order they read it in" | Untested |
| UC-04 A1 | A draft has no clock; the clock stops outside working hours | `engine/evaluate.test.ts` "UC-04 A1: the clock stops outside my working hours"; `core/escalation/ladder.test.ts` "UC-09 E3, UC-04 A1: nothing is planned for an MR that is merged, closed or a draft, …" | Proven |
| UC-04 A2 | For a bot's MR the accountable human is the first assignee who is a person | `core/timeline/build_timeline.test.ts` "UC-04 A2: …" | Proven |
| UC-04 A3 | Someone outside the team is counted Monday to Friday, 09:00 to 17:00, and never looked up | `core/timeline/build_timeline.test.ts` "UC-04 A3: someone outside the team is counted Monday to Friday, 09:00–17:00 Bern time, and never looked up" | Proven |
| UC-04 A4 | What already waited when Balto began to watch is not told afterwards; a review asked for while Chrome was closed is told at the next read | `engine/reminders.test.ts` "UC-04 A4: what already waited when Balto began to watch is not told afterwards", "a review asked for while Chrome was closed is told when Balto next reads GitLab" | Proven |
| UC-04 E5 | With no accountable human, every row that says "author" gives nobody. *No admin is told* | `core/timeline/derive_state.test.ts` "UC-04 E5: with no accountable human, every row that says "author" gives nobody" | Partly |

### UC-35 Tell an agent's MR from a person's

An MR whose author GitLab marks as a bot carries the tag "agent" beside the accountable person, on every row and in the Overview. The tag is a label: it changes no rule, no clock and no order ([rules](rules.md), R12).

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-35 | An MR opened by a bot account carries the tag; the tag changes no order and no clock | `engine/queue.test.ts` "UC-35: an MR opened by an agent says so; the tag changes no order and no clock"; `ui/app/views.test.ts` "UC-35: an MR opened by an agent carries the tag "agent" beside the accountable person" | Proven |

### UC-12 Set working hours, time off and availability

- **Actor:** any member · **Trigger:** part-time work, planned leave, a sick day, a heavy week · **Where:** the screen "Days"

**Main flow**

1. The member sets the hours they work on each weekday, in Bern time. A weekday with no hours is a day they do not work.
2. The member adds time off, from a moment to a moment, and removes it. There is no field for a reason, so nobody can read one.
3. The member sets their availability: Available, At capacity, or Away.
4. In a team these are saved to the member's own file in the team space, and every teammate's Balto reads them within 5 minutes. Alone they are kept in this browser or this VS Code.
5. From then on: the member's clocks pause outside their hours, on time off, on team holidays and while Away; their reminders are held until they work again; and they are not suggested as the next developer while on time off or Away, or when time off starts before they could use the response target.

**Alternative flows**

- **A3 At capacity.** The member is working and is not suggested as the next developer.
- **A5 Team holidays.** Clocks pause for everyone on a date listed in `team.json`. *No screen edits the list: an admin changes `team.json` in GitLab.*

**Errors**

- **E2 Overlapping entries** are counted once by the clock. *They are not merged into one entry in the file.*

**Not built:** review windows (A4), "Away until" a date (the availability control always sets Away with no end), the team calendar grid, the list of what an entry affects (step 4 of the server product), entering time off afterwards (A6), and the question after five working days at capacity (E3).

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-12 | Working minutes are those inside the member's pattern, in Bern time, less time off and team holidays, across a change of daylight saving | `core/clock/clock.test.ts` (29 tests titled "UC-12: …") | Proven |
| UC-12 step 4 | A member writes only their own file; entries that are over are dropped at the next write | `teamspace/space.test.ts` "E4.3: a member writes only their own file, and past entries are dropped" | Untested |
| UC-12 step 5 | Reminders are held outside working hours and shown when they start | `engine/service.test.ts` "E2.2 AC2: held outside working hours, shown when they start" | Untested |
| UC-12 A5 | A team holiday counts as zero for everyone, and wins over time off | `core/clock/clock.test.ts` "UC-12: a team holiday counts as zero"; `core/calendar/days.test.ts` "UC-12 A5: a team holiday wins over time off, and a non-working day over time off" | Proven |
| UC-12 E2 | Overlapping time off is not subtracted twice | `core/clock/clock.test.ts` "UC-12: overlapping time off is not subtracted twice" | Proven |

### UC-03 Define the working agreement

- **Actor:** a team admin, after the team agreed the values · **Trigger:** setup, or a retro decides to change something · **Where:** the screen "Agreement"

**Main flow**

1. Every member reads the values. An admin edits a draft: the response target, the escalation buffer, the reminder cap per day, the limit of open reviews per person, the times of the digest and of the list before the weekend, and the GitLab label that marks an MR urgent.
2. While the admin types, Balto shows "Changes in this draft" in words, and refuses a value out of its range or a set of rules that leaves nobody eligible.
3. The admin publishes. Balto commits `team.json` to the team space with the next version number, who published and when.
4. Every member's Balto uses the new values within 5 minutes, for every open review.
5. The history lists the versions, read from the last 20 commits of `team.json`: who published which, when, and what it changed.

**Alternative flows**

- **A1 A limit on open MRs awaiting review per author** (off by default). Over it, the author sees "Review before requesting more" on Home. It is a prompt, not a block.
- **A2 A response target per project.**

**Errors**

- **E1 A value out of range** is refused with the range.
- **E2 The rules leave nobody eligible** (a limit of 0 open reviews). Publishing is refused, and Balto says which rule causes it.
- **E3 Nothing changes against the published version.** Nothing is written.
- **E4 A second admin published meanwhile, or the member is not an admin.** GitLab refuses the commit; nothing changes, and the screen shows the version GitLab has.

**Rules**

- The ranges are those of the file's schema: target 0.5 to 40 hours, buffer 0 to 40 hours, cap 1 to 20, open reviews 1 to 50, author limit 1 to 50 or off, urgent label 1 to 60 characters.
- A commit that changes only the tracked projects keeps the version.
- `sparringLimit` and `hintSizeLines` are kept in the file for review plans, which are not built.

**Not built:** the preview against the last 30 days (step 2 of the server product), and telling members what a new version changed (step 3). **Differs:** a new version governs every open review at once, not only reviews requested after it was published.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-03 | An admin publishes version 2 and reads the history | e2e "UC-03: an admin publishes version 2 of the working agreement and reads the history; Settings keeps the notification choices" | Proven |
| UC-03 step 3 | Publishing commits `team.json` with the next version, who and when | `engine/agreement.test.ts` "step 3: an admin publishes a new version; team.json keeps it, with who and when" | Proven |
| UC-03 step 4 | A new version applies to reviews requested after publishing. *As built it applies to every open review at once* | — | Differs |
| UC-03 step 5 | The history is read from the commits of `team.json`, newest first, with what each version changed | `engine/agreement.test.ts` "step 4: the history is read from the commits of team.json, newest first, with what each version changed" | Proven |
| UC-03 A1 | Over the limit the author is prompted to review before requesting more | `engine/agreement.test.ts` "A1: over the limit, the author is prompted to review before requesting more", "UC-03 A1, A2: the author limit and each project's target come from team.json" | Proven |
| UC-03 A2 | A project's own target sets the clock of its MRs | `engine/agreement.test.ts` "A2: a project's own target sets the clock of its MRs" | Proven |
| UC-03 E1 | A value out of range is refused with the range | `engine/agreement.test.ts` "E1: a value out of range is refused with the range" | Proven |
| UC-03 E2 | A limit of 0 open reviews leaves nobody, and says so | `engine/agreement.test.ts` "E2: a limit of 0 open reviews leaves nobody, and says so" | Proven |
| UC-03 E3 | A version that changes nothing is not written to GitLab | `engine/agreement.test.ts` "E1, E2 and a version that changes nothing are not written to GitLab" | Untested |
| UC-03 E4 | A developer reads the agreement; GitLab refuses their version and nothing changes | `teamspace/space.test.ts` "UC-03 E4: a Developer cannot change team.json; an admin can"; `engine/agreement.test.ts` "a developer reads the agreement; GitLab refuses their version and nothing changes" | Proven |

### UC-20 See the team

- **Actor:** any member of a team · **Where:** the screen "Team"

1. The screen lists the members of the team space who are at least Developer, read from GitLab: name, how many reviews they hold open, and their availability in words: "Available", "At capacity", "Off today", "Away", "Away until 2 Dec".
2. A member who has never opened Balto has no member file. They are listed as "Not yet: gets no reminders", counted with the default hours, and can be named as reviewer.
3. People are added and removed in GitLab: "Manage people in GitLab" opens the project's member page.

**Never shown:** anyone's response times or other speed numbers ([rules](rules.md), R3), and why anyone is off (R17).

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-20 | Members and roles come from GitLab; the list says who is off and never why | `engine/queue.test.ts` "rule 17: a review is not reassigned to someone who is off, and the list says who is" | Untested |
| UC-20 step 2 | A member without a member file is listed, counted with default hours, and gets no reminders | — | Untested |

### UC-21 Track projects

- **Actor:** a team admin · **Where:** the screen "Projects"

1. The admin ticks the projects of the team's group that the team tracks. Balto commits the list to `team.json`; the agreement keeps its version.
2. Every member's Balto reads the open MRs of the tracked projects every 5 minutes. Every Developer of the team space reviews in every tracked project.

**Alternative flows**

- **A2 A tracked project is archived in GitLab.** Its MRs are not read. Projects shows "Archived in GitLab · not read", and offers an admin "Stop tracking".

**Not built:** "Track this project" from the popup, an allocation of members per project, a project filter.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-21 | An admin's list of tracked projects is saved to `team.json` and read by everyone | — | Untested |
| UC-21 A2 | A tracked project archived in GitLab is not read, and Projects says so | `engine/queue.test.ts` "UC-21 A2: a tracked project archived in GitLab is not read, and Projects says so"; `ui/app/views.test.ts` "UC-21 A2: Projects says when a tracked project is archived in GitLab" | Proven |

## 6. Working the queue

### UC-33 Work my decisions one at a time

- **Actor:** any member · **Trigger:** Home, scope "Needs me"
- **Why:** when agents write the MRs there are many more MRs than people. A decision is a row; everything else is a number.

**A decision** is an MR the member has to move: a review that waits on them; their own MR that came back, is ready to merge, or has no reviewer. Not a draft, and not a snoozed or dismissed MR. **The order** is fixed and the same everywhere: past the target, then due soon, then urgent, then the least time left, then the longest held, then the reference. No model ranks anything.

**Main flow**

1. Home shows the most pressing decision alone, as "Your next decision", with its one main action.
2. The member acts on it, or says "Later".
3. Balto shows the next. The other decisions follow under "Then", grouped by ticket, seven items at first, with "Show 12 more".

**Alternative flows**

- **A1 Nothing is the member's move.** "Nothing is your move.", and the counts by stage.
- **A2 Later.** The MR goes to the end of the queue until the view is closed. Nothing is stored and no clock changes. "Later" is offered only when there is another decision.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-33 | The most pressing decision is first and stands alone with its one action; the others follow by ticket; a draft and an MR that waits on someone else are not decisions | `engine/queue.test.ts` "UC-33: the most pressing decision is first; a draft and an MR that waits on someone else are not decisions"; `ui/app/views.test.ts` "UC-33: the most pressing decision stands alone, with its one action; the others follow by ticket"; e2e "UC-33 and UC-34: …" | Proven |
| UC-33 A1 | When nothing is the member's move, Home says so and counts the rest | `ui/app/views.test.ts` "UC-33 A1: when nothing is my move, Home says so and counts the rest" | Proven |
| UC-33 A2 | "Later" puts the decision at the end and shows the next one | `ui/app/views.test.ts` "UC-33 A2: "Later" puts the decision at the end and shows the next one" | Proven |

### UC-34 See every open MR by stage

1. Home shows the five stages, Draft, Pipeline, Review, Author, Ready, with how many MRs of the chosen scope are in each. The scopes are "Needs me", "Mine" and, in a team, "Team".
2. A click on a stage lists its MRs in that scope, by ticket.
3. MRs that are not the member's move are shown as counts under "Not your move" until asked for. A click on a count lists that stage. An MR the member reviewed and no longer holds is one of them. Alone, where there is no "Team" scope, the list a count opens is headed "Open MRs".

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-34 | The stages count every MR of the scope once; what is not the member's move is counted apart; a click on a stage or on a number lists it | `engine/queue.test.ts` "UC-34: the stages count every MR of the scope once, and what is not my move is counted apart"; `ui/app/views.test.ts` "UC-34: the line of stages counts the scope; a click on a stage lists it", "UC-34: what is not my move is numbers, and a number lists its stage", "UC-34: an MR I reviewed and no longer hold is counted under "Not your move" and can be listed" | Proven |

### UC-06 Review, take, and open in GitLab

- **Actor:** a reviewer · **Trigger:** a notification, or a natural break

**Main flow**

1. The reviewer sees the reviews that wait on them, least time left first, each with its author, project, ticket, pipeline state and clock.
2. The reviewer clicks "Review". The MR's changes open in GitLab. One tab per MR: a tab that already shows it comes forward.
3. The reviewer submits the review in GitLab: approve, request changes, or comments.
4. At the next read Balto passes the MR to its next holder.

**Alternative flows**

- **A1 Review session.** "Start a review session" holds reminders for 90 minutes, except urgent ones. "End session" ends it.
- **A2 Comments without approval** count as a response. The MR passes to the author.
- **A3 A review started but not submitted** leaves the MR with the reviewer.
- **A4 Take it.** In a team, any Developer takes an MR that needs a reviewer: Balto sets them as its reviewer in GitLab. A review taken this way is not announced to the one who took it.
- **A5 Take over.** A Developer who is not already one of its reviewers takes an MR whose reviewer has missed the target, never while that reviewer's commitment stands. Balto replaces the reviewers in GitLab with the one who took it.
- **A6 Open a part of the MR directly.** From a row, its details or "More", the member opens the MR's overview, its changes, its pipeline, its ticket or the project's list of MRs, or copies the MR's link or reference. Balto opens the page and reads nothing from it.

**Rules**

- Every address of a GitLab page is built in `src/gitlab/links.ts` from the MR's own link as GitLab gave it. With no pipeline or no Jira address there is no link, never a guessed one.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-06 | First-response time and time in review are counted in working minutes; two required approvals make each pending approver a holder | `core/timeline/build_timeline.test.ts` "UC-06: …" (three tests) | Proven |
| UC-06 A1 | A session holds reminders that are not urgent until it ends | — | Untested |
| UC-06 A2 | Comments without approval pass the MR to the author | `core/timeline/build_timeline.test.ts` "UC-06 A2: …" | Proven |
| UC-06 A3 | A review started but not submitted keeps the MR with the reviewer | `core/timeline/build_timeline.test.ts` "UC-06 A3: …" (two tests) | Proven |
| UC-06 A4 | "Take it" sets the member as reviewer in GitLab, and the row changes when GitLab answered; a review the member took is not announced to them | `engine/service.test.ts` "UC-06 A4: Take it sets me as reviewer in GitLab; the card changes when GitLab answered"; `engine/evaluate.test.ts` "UC-06 A4: a review I took myself is not announced to me" | Proven |
| UC-06 A5 | A take-over is offered only after the target is missed, and never while a commitment stands | `engine/evaluate.test.ts` "UC-06 A5: a take-over is offered only after the target is missed", "UC-06 A5: never while a commitment stands" | Proven |
| UC-06 A6 | The title of a row is a link to the MR; "More" lists the shortcuts and copying; a failed pipeline is itself the link; the links come from the MR's own link, also under a sub-path | `ui/app/views.test.ts` three tests titled "UC-06 A6: …"; `gitlab/links.test.ts` two tests titled "UC-06 A6: …"; `engine/queue.test.ts` "UC-06 A6: every MR carries its links, …"; e2e "UC-06 A6: from the side panel one click opens the MR in GitLab, and one click its changes" | Proven |

### UC-07 Commit to a time, hand off, or snooze

- **Actor:** a reviewer · **Trigger:** a review they cannot do now

**Main flow (hand off)**

1. The reviewer chooses "Can't review" on the row's details, in "More" or on a notification.
2. Optionally they say why: no time, wrong person, or away. Only "wrong person" is kept.
3. Balto lists the Developers of the team who can take the review, the next developer first with the reason for the pick, then those with fewer open reviews. Never the author, and never whoever holds it now.
4. The reviewer chooses one. Balto replaces them with that person in GitLab's reviewer field; other reviewers stay.
5. At the next read the new reviewer holds the MR, with their own clock.

**Alternative flows**

- **A1 Commit to a time.** "Within 1 hour", "By end of day" (offered only when more than 90 minutes of the day remain) or "Tomorrow morning", each a moment in the reviewer's own working hours. One commitment per round: a new one replaces it. It is saved to the member's own file, so the author sees it. The clock becomes "You: by 15:00", its level follows the promise instead of the target, and the target reminder gives way. While it stands nobody can take the MR over (UC-06 A5).
- **A2 Snooze.** The review is hidden until the moment of "Tomorrow morning", listed under "Snoozed" with that moment and "Wake now", and not reminded about. It is private to this browser and does not stop the response clock.
- **A3 Wrong person.** Kept in the member's own file. Balto does not suggest them for that MR again.
- **A4 Remove me as reviewer in GitLab.** The reviewer leaves the MR without naming anyone. If nobody else reviews it, it needs a reviewer again.

**Errors**

- **E1 Nobody else can take it.** The sheet says "Nobody else can take it now." A1 and A4 remain.
- **E3 The commitment is missed.** The reviewer gets a reminder, and the author is offered to reassign at once, without the buffer (UC-09).
- **E4 The person chosen is off** (time off, away, a team holiday, or a day they do not work). They cannot be chosen, and the engine refuses the write too: "Ana Rossi is off. Balto does not assign a review to someone who is off." Nothing changes in GitLab, and the reason is never shown.

**Not built:** the limit of two hand-offs per MR (E2 of the server product).

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-07 | A hand-off passes the MR to the new reviewer, who holds it from that moment; with two reviewers the other stays | `core/timeline/build_timeline.test.ts` "UC-07: a hand-off passes the MR to the new reviewer, …", "UC-07: with two reviewers, the one who hands off is replaced and the other stays" (the core's own action; the write to GitLab from the sheet has no test) | Partly |
| UC-07 step 3 | The sheet lists the people who can take the review; someone off cannot be chosen | `ui/app/views.test.ts` "UC-09: the sheet lists the people who can take the review; someone off cannot be chosen" | Untested |
| UC-07 A1 | A commitment is kept, shows on the row, sets the colour, and the target reminder gives way; the choices are in the member's hours | `engine/service.test.ts` "UC-07 A1: a commitment is kept, shows on the row, and the target reminder gives way"; `engine/evaluate.test.ts` "UC-07 A1: my commitment replaces the target and shows on the row"; `engine/reminders.test.ts` "UC-07 A1: my commitment sets the colour instead of the target"; `engine/choices.test.ts`; e2e "UC-07 A1: in the side panel, the details open under the row and a commitment to a time shows on it" | Proven |
| UC-07 A2 | A snoozed review leaves the list, is not reminded, and is listed with the moment it returns and "Wake now" | `engine/service.test.ts` "UC-07 A2: a snoozed review is not reminded and leaves the list"; `engine/queue.test.ts` "UC-07 A2: a snoozed MR is listed with the moment it returns, and can be woken"; `ui/app/views.test.ts` "UC-07 A2: …" | Proven |
| UC-07 A3 | "Wrong person" is kept in the member file, and that member is not suggested for the MR again | — | Untested |
| UC-07 A4 | "Remove me as reviewer in GitLab" removes only the member | — | Untested |
| UC-07 E1 | With nobody else, the sheet says so | — | Untested |
| UC-07 E3 | A missed commitment reminds the reviewer and offers the author to reassign at once | `core/escalation/ladder.test.ts` (the ladder's commitment tests) | Untested |
| UC-07 E4 | A review is not handed to someone who is off, and the list says who is, never why | `engine/queue.test.ts` "rule 17: a review is not reassigned to someone who is off, and the list says who is" | Untested |

### UC-31 Dismiss an MR from my lists

- **Actor:** any member · **Trigger:** "Dismiss" on an MR's row, in its details, in "More" or on the panel of its page
- **Dismiss means:** "do not show me this, and do not remind me about it".

**Main flow**

1. The MR leaves the member's lists and is listed under "Dismissed". Balto offers "Undo" for 8 seconds or until the next action.
2. Balto does not count it on the icon and sends the member no reminder about it. A notification on screen for it is withdrawn.
3. Nothing else changes: not GitLab, not the team space, not the response clock, and not what anyone else sees. Balto keeps a key, a time, the round and one flag, in this browser, and no text.

**Alternative flows**

- **A1 Restore.** The member chooses "Restore" under "Dismissed"; the MR is back in its list.
- **A2 It becomes the member's move anew.** They are asked to review it after the dismissal, or a new round starts with them as the holder. The MR returns by itself, marked "Back: asked again".
- **A3 The MR is merged or closed.** It leaves "Dismissed".
- **A4 A whole ticket.** The member dismisses, restores or snoozes every MR of one ticket that Balto shows them, in one step, with one Undo. An MR of the ticket that appears later is not covered. A ticket's snooze hides only the reviews that wait on the member.

**Errors**

- **E1 The MR waits on the member as reviewer.** Balto says "You are still its reviewer in GitLab" and offers "Hand off instead" (UC-07). The author is still offered to reassign after the target plus the buffer.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-31 | A dismissed MR leaves the lists, the number and the reminders, and is under "Dismissed", closed until opened, with "Restore" | `engine/queue.test.ts` "UC-31: a dismissed MR leaves the lists, the number and the reminders"; `ui/app/views.test.ts` "UC-31: a dismissed MR is under Dismissed, closed until opened, with Restore"; e2e "UC-31: dismiss from the side panel, find it under Dismissed, restore it"; `ui/popup/view.test.ts`, `content/pill.test.ts` "UC-31: …" | Proven |
| UC-31 step 3 | Nothing is sent to GitLab, and only a key, a time, a number and a flag are kept | `engine/queue.test.ts` "UC-31 step 3: nothing is sent to GitLab, and only a key, a time, a number and a flag are kept" | Proven |
| UC-31 A1 | "Restore" puts it back | `engine/queue.test.ts` "UC-31 A1: Restore puts it back" | Proven |
| UC-31 A2 | Asked to review after dismissing, it returns; a new round with the member as holder returns it; the same round does not | `engine/queue.test.ts` two tests titled "UC-31 A2: …" | Proven |
| UC-31 A3 | Merged, it leaves "Dismissed" | `engine/queue.test.ts` "UC-31 A3: merged, it leaves Dismissed" | Proven |
| UC-31 A4 | A ticket is dismissed, restored, snoozed and woken as one; a ticket act names at least one MR, and an unknown MR is refused | `engine/queue.test.ts` three tests titled "UC-31 A4: …"; `ui/app/views.test.ts` "UC-31 A4: several MRs of one ticket are one item, closed until opened, and can be dismissed and snoozed as one" | Proven |
| UC-31 E1 | The member stays the reviewer in GitLab and the author is still offered "Reassign"; the line says so and offers to hand off | `engine/queue.test.ts` "UC-31 E1: I stay the reviewer in GitLab and the author is still offered Reassign"; `ui/app/views.test.ts` "UC-31 E1: …" | Proven |

## 7. Naming the reviewer and reminding

### UC-05 Suggest the next developer

- **Actor:** an author, in a team · **Trigger:** their MR is ready and GitLab shows no reviewer
- **GitLab's reviewer field is the only record of who reviews.** Balto suggests; a person sets.

**Main flow**

1. Balto works out the **next developer** among the Developers of the team space.
2. Balto shows the author the suggestion with its reason, on the MR's row, in the pill on its page and in a notification: "Ben is next: 0 reviews today, 3 this week."
3. The author clicks "Set Ben as reviewer". Balto sets Ben as the MR's reviewer in GitLab, then reads the MR again: the row changes when GitLab has answered, not before.
4. Ben's own Balto tells Ben at its next read.

**Step 1 in detail.** A Developer is free to take the MR when they are not its author or accountable human, did not say "wrong person" for it, are not off today (on time off, Away, on a team holiday, or on a weekday they do not work), do not go on time off before they could use the response target, are not At capacity, and hold fewer open reviews than the agreement's limit. Among those, Balto picks the one with the fewest reviews assigned today; ties go to the fewest in the last seven days, then to someone working now, then to the one assigned longest ago, then to the user name. Reviews assigned are counted, not reviews finished, from the team's open MRs as every browser reads them.

**Alternative flows**

- **A1 The author already chose a reviewer in GitLab.** Nothing is suggested: the MR waits for that review.
- **A2 Someone else.** In a team the author opens "Someone else" and chooses from the list of UC-07 step 3.
- **A4 Tied on load.** Someone working now comes before someone who starts later.
- **A10 Someone about to go on time off** is not suggested.

**Errors**

- **E1 Nobody is eligible.** There is no suggestion and no "Set" button. The MR stays in "Needs reviewer", and the author sets a reviewer in GitLab.
- **E5 Alone, with no team.** There is no suggestion.
- **E6 Someone on a team holiday or a day they do not work** is not suggested. The suggestion uses the same test as the write (UC-07 E4), so a person the write would refuse is never suggested. A member with no member file is never "off" by this test: Balto does not know their days.

**Not built:** review plans (sparring partners and pools, UC-22), so the pick is always among everyone; the wait of 5 working minutes before the suggestion (it is made at once).

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-05 | The author is offered the next developer, with the reason; one click sets them in GitLab | `engine/evaluate.test.ts` "UC-05: the author is offered the next developer, with the reason"; e2e "UC-25, UC-05: on my MR's page the pill offers the next developer; one click sets them in GitLab" | Proven |
| UC-05 step 3 | Who is eligible, and in which order. Someone on time off or away is not suggested | `core/assignment/choose_reviewers.test.ts` "UC-05 step 3: who is eligible as next developer" (block); `engine/evaluate.test.ts` "UC-05 step 3: someone on time off or away is not suggested" | Proven |
| UC-05 notes | The same situation always gives the same person, whatever the order of the candidates; the result explains the pick | `core/assignment/choose_reviewers.test.ts` two tests titled "UC-05 notes: …" | Proven |
| UC-05 A1 | A reviewer GitLab shows is followed; nothing is suggested | `core/timeline/build_timeline.test.ts` "UC-05 A1: …" | Proven |
| UC-05 A2 | The author sets a person they chose from the list | `engine/queue.test.ts` "UC-09: the author reassigns to a person they chose from the list" (the reassign path) | Untested |
| UC-05 A4 | Among those tied, someone working now comes first | `core/assignment/choose_reviewers.test.ts` "UC-05 A4: …" | Proven |
| UC-05 A10 | Not with less than the response target of working time before time off | `core/assignment/choose_reviewers.test.ts` "UC-05 A10: …" | Proven |
| UC-05 E1 | Nobody eligible gives no suggestion | `core/assignment/choose_reviewers.test.ts` "UC-05 E1: nobody eligible gives null" | Proven |
| UC-05 E5 | Alone there is no suggestion | `engine/evaluate.test.ts` "my own MR without a reviewer is mine to move, with no suggestion when alone" | Untested |
| UC-05 E6 | Someone on a team holiday or a day they do not work is not suggested | `engine/evaluate.test.ts` "UC-05 E6: someone on a team holiday or a day they do not work is not suggested" | Proven |

### UC-25 Act from the MR page in GitLab

- **Actor:** the author or a reviewer · **Trigger:** they are on the MR's page in GitLab, on the allowed address · **Host:** Chrome. In VS Code the status bar item of UC-36 A3 does this job.

**Main flow**

1. Balto shows a pill at the bottom right of the page, in its own shadow root, that says whose move it is: "Ana holds it · 4 h left", "Nobody holds it · Set one", "You hold it · answer the review", "Draft · no clock", "Pipeline holds it".
2. A click opens a small card with the one next action: "Set Ben as reviewer in GitLab", "Reassign to Ben in GitLab" or "Take it in GitLab", then "Dismiss" and "Open in the side panel".
3. After an action that changed GitLab the card says "Done in GitLab. Reload the page…".

**Alternative flows**

- **A1 A dismissed MR.** The pill reads "Dismissed · Ana holds it"; opened, it offers "Restore".
- **A2 A reviewer has committed.** The pill says "… · committed".

**Errors**

- **E1 Balto does not show this MR** (a project the team does not track, an archived project, or an MR that is not the member's when alone). No pill.

**Rules**

- A page may ask the service worker only about the MR on it, and only for these acts: set the reviewer, take, reassign, dismiss, restore. Everything else from a page is ignored.
- The write itself is made from the page, with the page's CSRF token, after it passed the guard twice ([rules](rules.md), R1).

**Not built:** "Someone else" and the review plan on the card; the pill staying closed while the side panel shows the same MR.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-25 | The pill says whose move it is, in every state | `content/pill.test.ts` "says whose move it is, in every state" (names no ID) | Untested |
| UC-25 step 2 | On the author's MR page the pill offers the next developer; one click sets them in GitLab | e2e "UC-25, UC-05: on my MR's page the pill offers the next developer; one click sets them in GitLab" | Proven |
| UC-25 step 7 | Only the reviewers of an MR can be changed, and nothing else of it; GitLab records who asked | `gitlab/guard.test.ts` "UC-25 step 7: allows changing the reviewers of an MR, and nothing else of it"; `gitlab/api.test.ts` "UC-25 step 7: sets the reviewers, and GitLab records who asked"; `content/bridge.test.ts` "sends an allowed write with the page's CSRF token and the session" | Proven |
| UC-25 A1 | A dismissed MR's pill says so, and still whose move it is | `content/pill.test.ts` "UC-31: a dismissed MR says so, and still whose move it is" | Untested |
| UC-25 E1 | A project the team does not track: nothing | `content/pill.test.ts` "a project the team does not track: nothing" | Untested |

### UC-08 See what blocks my MRs

- **Actor:** an author · **Where:** Home, scope "Mine", and the Overview (UC-32)

1. Each of the author's MRs shows its state, who holds it, how long they have held it in working time, the clock against the target when one runs, and one next action.
2. When the author is the holder, the next action is theirs: "Answer" opens the MR in GitLab.
3. When the reviewer is past the target plus the buffer, or missed their commitment, the next action is "Reassign…" (UC-09).

**Alternative flows**

- **A2 Urgent.** An MR that carries the GitLab label the agreement names is urgent. Its reminder passes the daily cap and a review session, never the working hours. Balto reads the label; a person sets it in GitLab.
- **A4 Approved, not merged.** The title opens the MR in GitLab. Balto never offers "Merge".

**Not possible without a server:** a nudge to another person. The reviewer's own Balto reminds them; the author gets the offer to reassign instead.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-08 | A row carries one next action; the rest is in "More" | `ui/app/views.test.ts` "UC-08: a row carries one next action, the rest is in More" | Proven |
| UC-08 A2 | An urgent MR's reminder passes the cap and the session, never the working hours | `core/timeline/build_timeline.test.ts` "UC-08 A2: …" (the core's mark; the label and the dispatcher's exception have no test) | Partly |
| rule 1 | Nothing on Home, in the Inbox, on a row or in a menu offers to merge or approve | `ui/app/views.test.ts` "rule 1: nothing on Home offers to merge or approve, also not for a whole ticket", "rule 1: no entry, row or menu offers to merge or approve" | Proven |

### UC-09 Remind and escalate

- **Actor:** the Timer · **Trigger:** every minute, the dispatcher looks for moments that are due
- **Each host speaks only to its own user.** A reminder for Ana is produced by Ana's Balto. Nothing is sent to another person, so nothing needs a coordinator.

**The moments**

| Moment | Whose Balto tells them | Due | Title | Buttons |
|---|---|---|---|---|
| Review requested | The reviewer's | At once | "Sam asks for your review: {title}" | Review in GitLab · Commit to a time |
| Urgent review | The reviewer's | At once | "Urgent: Sam asks for your review: {title}" | Review in GitLab · Commit to a time |
| Due soon | The reviewer's, unless they committed | When the due-soon window begins | "Review due in 1 h: {title}" | Review in GitLab · Commit to a time |
| Target missed | The reviewer's | At the response target | "Review waiting 4 h: {title}" | Review in GitLab · Commit to a time |
| Commitment missed | The reviewer's | At the promised moment | "You said by 15:00: {title}" | Review in GitLab · Can't review |
| No reviewer yet | The author's | At once | "No reviewer yet: {title}. Ben is next." | Set Ben as reviewer · Choose |
| No answer | The author's | At the target plus the buffer, or at a missed commitment | "Ana has not answered in 6 h: {title}" | Reassign to Ben · Choose someone |
| Changes requested | The author's | At once | "Ana asked for changes: {title}", naming the reviewer who answered | Open in GitLab |
| Approved | The author's | At once | "Approved: {title}" | Open in GitLab |
| Waiting on the author | The author's | After 24 working hours with the author | "Waiting on you for a working day: {title}" | Open in GitLab |
| Approved, not merged | The author's | After 24 working hours ready to merge | "Approved a working day ago, not merged: {title}" | Open in GitLab |
| Daily digest | Each member's | At the digest time, when a review already waited | "3 reviews wait on you, the oldest for 5 h" | Open the queue |
| Before the weekend | Each member's | At the pre-weekend time on the last working day of the member's week | "2 MRs would wait over the weekend" | Open the queue |

The second line of a notification is the MR's reference, the author's first name and the project. No description, no comment text.

**Rules of the dispatcher** (`src/engine/dispatcher.ts`, the only code that shows a notification)

1. **One person, one MR.** Per MR only its latest due moment is shown; earlier ones are settled with it. A newer notification replaces the older one; one about an MR that no longer waits is withdrawn.
2. **Held, and shown later:** outside the member's working hours, on time off, while Away, while GitLab cannot be reached, during a review session unless urgent, and while the MR is snoozed.
3. **The daily cap.** A notification counts once against the cap, however many moments of its MR it settles; an urgent one does not count. A reminder that is not urgent and would pass the cap is not shown on the desktop: it goes to the Inbox, and is not shown the next day.
4. **Fresh before speaking.** If the MR was read more than 60 seconds ago, Balto reads it again. If the moment is no longer planned, nothing is shown. If the read fails, the reminder is held and shown at a later pass, once a read works.
5. **Not told afterwards:** a moment more than two days late, and a moment that passed before Balto first read an MR that was already waiting when Balto began to watch.
6. **Not on the desktop, still in the Inbox and the icon's number:** a kind the member turned off in Settings, and every reminder while notifications are off altogether or blocked by the host. What was settled this way is not replayed when notifications come back.
7. **A refused notification** does not stop the others; Settings shows the last refusal.
8. **Dismissed MRs** get none (UC-31).

**The Inbox** lists what was shown in the last 14 days, one entry for each MR, newest first, with "2 earlier". Each entry shows what happened, the MR as a link, how it stands **now** as pills (state, whose move, clock), and the row's own action and "More". An entry with nothing left to do is dimmed. "Only what needs me" keeps the entries that are the member's move. The comments on the member's own MRs are entries too, but only under the filter "Comments" (A6).

**A click on a notification.** A click on the body opens the MR in GitLab and its row in the panel. "Review in GitLab" opens the MR. "Commit to a time", "Can't review", "Choose" and "Choose someone" open that sheet in the panel. The digest opens Home.

**Alternative flows**

- **A1 The holder is the author.** The author is reminded after 24 working hours. The reviewer is not.
- **A4 The reviewer's time off starts before a reminder's moment.** *As built:* that reviewer's later reminders are dropped, and so is the author's offer to reassign when it would not come earlier. Nobody is told that the holder is away, and nothing is reassigned.
- **A5 An approved MR sits unmerged for 24 working hours.** The author is reminded.
- **A6 Someone comments on my MR** (proposed 3 December 2026; the choices below were taken by recommendation, decision N20). An **open comment** is a thread on an open MR the member wrote that GitLab lets be resolved, that someone other than the member started, and that is not resolved. Balto reads them as UC-24 A9 says.
  1. When an MR of the member has open comments the Inbox has not told yet, the dispatcher adds one Inbox entry for it: "2 new unresolved comments", with the MR, at once. A reply in a thread, a thread the member started, and a plain comment that cannot be resolved are nothing new.
  2. **Not on the desktop.** The entry is never a notification, so it counts against no cap and waits for no working hours.
  3. **Not in the Inbox by default.** The entries of comments are one group per MR, shown only under the Inbox's filter **"Comments"**: a chat icon, the number of open comments on all the member's MRs now, and a dot while an entry of them is unread. The Inbox's own dot and number in the bar do not count them.
  4. **The entry shows what is open now:** "3 unresolved". A thread resolved and opened again is new again.
  5. **When every comment of the MR is resolved**, its entries are marked read, say "All resolved" and are dimmed: nothing is left to do. They stay the 14 days every entry stays. When the MR is merged or closed, its entries are read and dimmed as every other entry.
  6. A dismissed MR is in no list, so it makes no entry and is not counted (UC-31); what was told of it is kept.

**Errors**

- **E3 The MR was merged or closed between planning and sending.** Nothing is planned for it, and a notification on screen is withdrawn.

**Not built:** the highlight at half of the target (step 1 of the server product); skipping a reminder after recent activity (A2); one reminder for several MRs of a ticket; telling admins about "Needs owner" and "reader out of date"; nudges; chat messages.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-09 | A review requested is told at once, with two buttons; due soon in the target's last hour; then at the target | `engine/service.test.ts` "the ladder: a review requested is told at once, in Chrome, with two buttons"; `engine/evaluate.test.ts` "the ladder plans my reminders: at once, due soon in the target's last hour, at the target"; `engine/reminders.test.ts` "due soon: one reminder, with the system's sound, as the target nears"; e2e "X4: a reminder reaches Chrome's notification centre, with sound; the red alert icon is in the build" | Proven |
| UC-09 step 3 | Past the target plus the buffer the author is told, and can reassign to the next developer or choose someone | `engine/evaluate.test.ts` "UC-09 step 3: the author is offered to reassign after the target plus the buffer"; `engine/queue.test.ts` "UC-09: past the target plus the buffer the author is told, and can reassign to the next developer or choose someone", "UC-09: the author reassigns to a person they chose from the list" | Proven |
| UC-09 rule 1 | A newer moment replaces the older; an MR no longer waiting withdraws it | `engine/service.test.ts` "E2.2 AC3: a newer moment replaces the older; the MR no longer waiting withdraws it" | Untested |
| UC-09 rule 2 | Held outside working hours and shown when they start | `engine/service.test.ts` "E2.2 AC2: held outside working hours, shown when they start" | Untested |
| UC-09 rule 3 | One notification counts once against the daily cap, and an urgent one not at all; a reminder over the cap is in the Inbox, not on the desktop | `engine/service.test.ts` "UC-09: one notification counts once against the daily cap, and an urgent one not at all", "UC-09: a reminder over the daily cap is in the Inbox, not on the desktop", "E2.2 AC2: the daily cap holds the fourth reminder" | Proven |
| UC-09 rule 4 | Nothing is shown when the fresh read says the holder changed; a reminder is held while the fresh read fails, and shown once it works | `engine/service.test.ts` "UC-09: a reminder is held while the fresh read of its MR fails, and shown once it works", "E2.2 AC1: nothing is shown when the fresh read says the holder changed" | Proven |
| UC-09 rule 6 | With a kind turned off, with notifications off, or with them blocked, nothing is shown and the Inbox and the icon still say it | `engine/service.test.ts` "UC-09: with notifications off or blocked, nothing is shown and the Inbox still says it", "notifications off: nothing is shown, the icon still counts"; `engine/agreement.test.ts` "reviews turned off: no notification, but the inbox and the icon still say it" | Proven |
| UC-09 rule 7 | A notification the host refuses does not stop the others, and Settings says why | `engine/reminders.test.ts` "a notification Chrome refuses does not stop the others, and Settings says why" | Untested |
| UC-09 changes | "Changes requested" names the reviewer who asked, not the author; when nobody is known it says "A reviewer asked for changes" | `engine/service.test.ts` "UC-09: "changes requested" names the reviewer who asked, not the author" | Proven |
| UC-09 digest | One digest a day at the set time, only when a review already waited; one list on the last working day of the member's week | — | Untested |
| UC-09 A1 | While the author holds the MR, only the author is reminded, after 24 working hours | `core/escalation/ladder.test.ts` "UC-09 A1: …" | Proven |
| UC-09 A4 | When the holder's time off starts after the assignment, the author is told and the review moves on. *As built the reminders are dropped and nobody is told* | `core/escalation/ladder.test.ts` "UC-09 A4: …" (the core's moment, which the engine discards) | Differs |
| UC-09 A5 | An approved MR that sits unmerged for 24 working hours reminds its author | `core/escalation/ladder.test.ts` "UC-09 A5: …" | Proven |
| UC-09 A6 | A comment someone else starts on the member's MR makes one Inbox entry, saying how many are new; never a notification, never against the cap. The entry shows the open comments now; a reply or the member's own thread is nothing new; when all are resolved the entries are read and dimmed; one opened again is new. The entries are only under "Comments", with the chat icon, the number and a dot; the Inbox's dot does not count them; looking at each view marks only its own entries read | `engine/service.test.ts` three tests titled "UC-09 A6: …"; `engine/comments.test.ts` three tests titled "UC-09 A6: …"; `ui/app/views.test.ts` four tests titled "UC-09 A6: …"; e2e "UC-09 A6: a comment on my MR is under the Inbox's filter "Comments", with its icon and number, and not shown by default" | Proven |
| UC-09 E3 | Nothing is planned for an MR that is merged, closed or a draft | `core/escalation/ladder.test.ts` "UC-09 E3, UC-04 A1: …" | Proven |
| X4 Inbox | One entry per MR with the newest first; the state now; what the MR allows now; a merged MR's entry is dimmed and offers nothing | `engine/queue.test.ts` four tests titled "X4 Inbox: …"; `ui/app/views.test.ts` two tests titled "X4 Inbox: …", ""Only what needs me" keeps the entries that are my move"; e2e "X4 Inbox and the Overview: …" | Proven |
| X4 | A click on a notification's body opens the MR and its row; a button that needs a choice opens its sheet | `engine/note_click.test.ts` "X4: a click on the body opens the MR in GitLab and its row in the panel", "X4: "Review in GitLab" opens the MR; no sheet, so the panel is left as it is", "UC-07 A1: "Commit to a time" opens the MR and that sheet in the panel" | Proven |
| rule 4 | Only the dispatcher shows a notification, in Chrome and in VS Code | `architecture.test.ts` "rule 4: only the dispatcher shows a notification", "rule 4 in VS Code: …" | Proven |

### UC-10 Hand an MR back after changes

1. The author sees "With the author" on their MR and "Answer" as its next action.
2. The author makes the changes and **re-requests the review in GitLab's Reviewers list**. The row's details say so.
3. At the next read the MR is back with the same reviewer, in a new round with a new response clock.

**Not built:** a "Hand back" button in Balto. It waits for a request that works on the team's GitLab version ([roadmap](roadmap.md), risk S6).

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-10 | The author hands the MR back from Balto. *There is no such action: the details say to re-request the review in GitLab* | — | Not built |
| UC-10 E2 | A re-request in GitLab returns the MR to the same reviewer and starts one new round, at GitLab's time | `core/timeline/build_timeline.test.ts` "UC-10 E2: a re-request in GitLab starts a new round at GitLab's time", "UC-10 E2: a re-request without an activity entry is placed when it was seen" | Proven |
| UC-10 A1 | A push without a re-request leaves the MR with the author | `core/timeline/build_timeline.test.ts` "UC-10 A1: …" | Proven |
| UC-10 A2 | Approved with comments is ready to merge and starts no round | `core/timeline/build_timeline.test.ts` "UC-10 A2: …" | Proven |
| UC-10 E1 | A push that removes approvals returns the MR to the approvers | `core/timeline/build_timeline.test.ts` "UC-10 E1: …" (two tests) | Proven |

### UC-11 Land an approved MR

1. When every required approval is given, the author's Balto says "Approved: {title}", and the MR is the author's decision in the stage "Ready".
2. The author merges in GitLab. Balto has no button for it.
3. At the next read the MR leaves every list.

After 24 working hours ready and unmerged, the author is reminded once (UC-09 A5).

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-11 | An approved MR is the author's decision, and Balto offers no merge | `ui/app/views.test.ts` "rule 1: …" (two tests) | Untested |

## 8. Seeing the whole

### UC-32 See my merge requests as a tree

- **Actor:** any member · **Trigger:** the screen "Overview"

**Main flow**

1. Balto lists the member's own open MRs under their Jira ticket. The ticket is the upper-case Jira key the branch is named after, as in `feat/ATK-102-retry`; without one, the first key the MR's title or description names. MRs that name none are under "No ticket", last.
2. An MR whose target branch is the source branch of another of the member's open MRs in the same project is drawn under it, at any depth. An MR whose branch follows a colleague's branch is a root.
3. Each MR shows its state, whose move it is, and how long it has been so, in working time.
4. A click on a ticket opens it in Jira, at `{address}/browse/{key}`. The address is the one the member set in Settings, else the team's from `team.json`.

**Alternative flows**

- **A1 The lifecycle.** Each ticket shows the five stages with how many of its MRs are in each, and the most pressing clock of each stage. The state of an MR opens the same line for that MR; one is open at a time.

**Errors**

- **E1 No Jira address is set.** Tickets are plain text, and the screen says where to set one. An address that does not start with `http://` or `https://` is refused. Balto never guesses an address.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-32 | A branch that follows another hangs under it; branches of one ticket are bound together; a branch that follows a colleague's is a root; each MR says its state and how long | `engine/queue.test.ts` three tests under "The Overview: MRs as a tree under their Jira ticket" (name no ID); `ui/app/views.test.ts` "the Overview draws a branch that follows another under it, …"; e2e "UC-32 and UC-34 in VS Code's look: the Overview and Home, light theme" | Proven |
| UC-32 A1 | Each MR and each ticket say where they stand in the lifecycle; a stage carries the most pressing clock of its MRs | `engine/queue.test.ts` two tests titled "UC-32 A1: …"; `ui/app/views.test.ts` "UC-32 A1: the ticket shows its lifecycle, and the state of an MR opens that MR's own" | Proven |
| UC-32 E1 | A ticket is a link only once a Jira address is set, and then to that address | `engine/queue.test.ts` "rule 21: a ticket is a link only once a Jira address is set in Settings, and then to that address"; `gitlab/links.test.ts` "UC-06 A6: no pipeline and no ticket give no link, never a guessed one" | Untested |

### UC-37 Ask Claude Code from Chrome

- **Actor:** a member whose workspace is open in VS Code, with Balto and Claude Code there · **Trigger:** the member opens the Claude tab in Chrome · **Precondition:** the tab is turned on in Settings (A10)
- **What it is:** a remote control for the member's own Claude Code. It produces no finding on a merge request, and no merge request data is attached to a prompt. How to use it: [the guide](guides/claude-tab.md).

**Main flow**

1. In VS Code the member runs "Balto: Connect Chrome to Claude Code". Balto listens on the workspace's loopback address, makes the port reachable from the member's computer, and copies a connection code.
2. The member pastes the code in the Claude tab. Chrome asks once to allow this computer's own address. The tab says "Claude Code in *workspace*".
3. The member sends a prompt. Claude Code runs in the workspace; its words appear as it writes them, and each tool it uses is named. A prompt sent when there is no conversation yet starts one.
4. The next prompt continues the same conversation.

**Alternative flows**

- **A1 The panel is closed while Claude works.** Claude goes on; opened again, the panel shows the conversation and what was written meanwhile.
- **A2 Stop.** The turn of the conversation that is shown ends; the conversation can go on.
- **A3 Claude Code's settings did not allow a tool.** The tab names the tool and says where that is decided.
- **A4 New conversation.** One more conversation is added and shown, with a Claude Code session of its own. The ones before it are kept as they were.
- **A5 Open in VS Code.** The conversation that is shown is opened in the Claude Code extension of that window.
- **A6 Disconnect, in Chrome,** forgets the address and the code in the browser. **Stop sharing, in VS Code,** closes the port and forgets the code; "Forget everything" does the same.
- **A7 The VS Code window is loaded again.** Once shared, Claude Code is shared again on the same port, and the code still works, until the member stops sharing. A second window leaves the port to the first, and takes the sharing over when the member connects from it.
- **A8 Several conversations.** The switcher in the bar under the prompt lists the conversations of the workspace, under "In Balto", each by the first line of its first prompt, with those where Claude is working first, then the most recently active. Where Claude is working now, its choice says "working", also for a conversation that is not shown, and the switcher shows a turning wheel when it is the one shown. Choosing in the switcher shows another conversation. Each continues its own Claude Code session, and Claude can work in several at the same time: sending a prompt in one does not wait for another. The mark follows what happens within 3 seconds while the tab is open.
- **A9 Close a conversation,** from the bar's menu "Conversation actions". Balto forgets it; Claude Code keeps its own record. If Claude is working in it, the tab asks first, and the turn is stopped. The others go on.
- **A11 Every Claude Code session that is open.** The switcher also lists the Claude Code sessions open on the machine where the workspace runs that were not started from the tab: in a terminal or in the Claude Code extension, in any folder. They are grouped by project, the git repository's name and branch (a folder outside git by its name, "Other folders" when unknown), the workspace's first; each says its title (Claude Code's own, else its name), where it runs ("VS Code", "Terminal") and "working" where Claude Code says it works. Chosen, it is shown: its prompts, Claude's words and the tools it used, read again every 3 seconds, with a line that what is sent continues it here as a copy. Sending starts a conversation of the tab's own, under that session's title and in its folder, that begins as a copy of it (`--resume … --fork-session`); the session itself is never written to. The bar shows the project of what is shown, else the workspace's.
- **A10 The Claude tab is an option.** It is off until the member turns on "Show the Claude tab" in Settings, under "Claude Code". While it is off there is no Claude item in the navigation, the service worker answers none of the tab's messages, and Balto asks nothing of this computer. Turning it off forgets the address and the code in this browser, as "Disconnect" does; turned on again, it starts not connected.

**Errors**

- **E1 VS Code does not answer.** The tab says so and offers to try again or to connect with a new code.
- **E2 Claude Code fails or is not found.** The tab shows what Claude Code said, for example that the AWS sign-in expired.
- **E3 The code is wrong, was replaced, or names another machine.** Refused; a wrong code and a replaced code get the same answer.
- **E4 A request from a web page, or by a name that is not this computer.** Refused, also with the right code.
- **E5 A prompt while Claude works in that conversation, an empty one, or one of more than 100 000 characters.** Refused.
- **E6 A ninth conversation.** Refused: "There are 8 conversations already. Close one to start another." After one is closed there is room again.
- **E7 Balto in VS Code is older than Balto in Chrome** and keeps one conversation only. Chrome does not connect: "Balto in VS Code is older than this Balto and has to be updated."
- **E8 A conversation that is not there:** it was closed, or the VS Code window was loaded again. Whatever is asked of it is refused in one word, and nothing runs.

**Rules**

- One turn is one process: `claude -p --output-format stream-json --verbose --include-partial-messages`, with no flag that widens what Claude Code may do. The prompt goes to its input, never into its arguments. With several conversations working, there are that many processes, eight at most.
- **Claude Code's own files are only read** (A11): the file it keeps for each process that runs, in `sessions` of its folder (`CLAUDE_CONFIG_DIR`, else `~/.claude`), the end of a session's record in `projects`, and git's `HEAD` and `config` for the project. Nothing is written there, and a session open elsewhere is never sent a prompt: only a copy of it is. A run of `claude -p`, a process that ended, and a file that misses a field are not listed. Of a record, what Claude thought, what a tool returned, what Claude Code added to a prompt (a reminder, the editor's selection, a command's output) and a summary of what was compacted are not passed on.
- Passed on: Claude's words, a tool's name with a file or the first line of a command, a refusal, and how the turn ended. Not passed on: what Claude thought, and what a tool returned.
- The conversations are kept in memory in VS Code, the last 5000 events of each, while the window is open. Chrome keeps nothing of them: not which one was shown, and not a title.
- "Stop sharing" stops every turn. The conversations stay in memory until the window closes.

| ID | Criterion | Proven by | State |
|---|---|---|---|
| UC-37 | Connect with the code, send a prompt, read the answer, go on in the same conversation | e2e "UC-37 steps 1 to 4: connect with the code, send a prompt, read the answer, and go on in the same conversation"; `ui/app/claude.test.ts` (steps 1 to 4); `vscode/claude/share.test.ts` "UC-37 step 1: …"; `vscode/claude/run.test.ts` "UC-37: Claude Code runs in the workspace, headless, gets the prompt on its input and its lines are passed on" | Proven |
| UC-37 A1 | Claude goes on while the panel is closed; opened again, the panel shows the conversation | e2e "UC-37 A1 and A2: …"; `ui/app/claude.test.ts` three tests titled "UC-37 A1…" | Proven |
| UC-37 A2 | "Stop" ends the turn | e2e "UC-37 A1 and A2: …"; `vscode/claude/conversation.test.ts`, `vscode/claude/run.test.ts` | Proven |
| UC-37 A3 | A tool is named with what it was used on, and a refusal is said at the end of the turn | `vscode/claude/stream.test.ts` "UC-37 A3: …"; `ui/app/claude.test.ts` "UC-37 A3: …" | Proven |
| UC-37 A4, A5, A6 | A new conversation is added and the one before it is kept; "New conversation", "Open in VS Code", "Close conversation" and "Disconnect" are in the bar's menu "Conversation actions"; "Disconnect" forgets the code in this browser | `ui/app/claude.test.ts` "UC-37 A4, A5 and A6: …"; e2e "UC-37 E1 and A6: …"; `engine/claude.test.ts`; `vscode/claude/share.test.ts` | Proven |
| UC-37 A7 | After the window is loaded again, Claude Code is shared as before and the code still works | `vscode/claude/share.test.ts` "UC-37: after the window is loaded again, Claude Code is shared as before and the code still works" (names no flow) | Untested |
| UC-37 E1 | When VS Code stops answering the tab says so | e2e "UC-37 E1 and A6: …"; `ui/app/claude.test.ts` "UC-37 E1 and E3: …" | Proven |
| UC-37 E2 | A failure of Claude Code is shown in its own words | `vscode/claude/run.test.ts`, `vscode/claude/conversation.test.ts` | Proven |
| UC-37 E3 | A code for another machine is no code; a wrong and a replaced code get the same answer | `engine/claude.test.ts` "UC-37 E3: a code for another machine is no code, so a prompt can only go to this computer"; `vscode/claude/bridge.test.ts`; `claude/protocol.test.ts` | Proven |
| UC-37 E4 | A web page cannot use the bridge, also when it knows the code; an address put into storage by other means is never asked unless it is this computer | e2e "UC-37 E4: a web page cannot use the bridge, also when it knows the code"; `engine/claude.test.ts` "UC-37 E4: …"; `vscode/claude/bridge.test.ts` | Proven |
| UC-37 E5 | A prompt while Claude works in that conversation, an empty one, or one of more than 100 000 characters is refused | `vscode/claude/bridge.test.ts`, `vscode/claude/conversation.test.ts` | Proven |
| UC-37 A8 | Several conversations are kept, each with its own Claude Code session and its own events, and their turns run at the same time; the switcher in the bar names each by the first line of its first prompt and says where Claude is working, also for one that is not shown; choosing in it shows another; a title is shown as text | e2e "UC-37 A8 and A9: Claude works in one conversation while another is shown; the list says where it is working, and a conversation can be closed"; `vscode/claude/conversation.test.ts` three tests, `vscode/claude/bridge.test.ts` three tests, `claude/client.test.ts`, `engine/claude.test.ts` two tests and `ui/app/claude.test.ts` six tests, titled "UC-37 A8: …" | Proven |
| UC-37 A9 | Closing a conversation forgets it; a turn that runs in it is stopped first, and the others go on | e2e "UC-37 A8 and A9: …"; `vscode/claude/conversation.test.ts`, `vscode/claude/bridge.test.ts`, `claude/client.test.ts`, `engine/claude.test.ts`, `ui/app/claude.test.ts` "UC-37 A9: …" | Proven |
| UC-37 E6 | A ninth conversation is refused, also when a prompt would start it; after one is closed there is room again | `vscode/claude/conversation.test.ts`, `vscode/claude/bridge.test.ts`, `claude/client.test.ts`, `engine/claude.test.ts` "UC-37 E6: …"; `ui/app/claude.test.ts` "UC-37 E6 and E7: …" | Proven |
| UC-37 E7 | A Balto in VS Code that keeps one conversation only is told apart and not connected to, and the tab says that it has to be updated. *The other direction is not handled: an older Balto in Chrome that meets the new bridge says "Something else answers at this address"* | `claude/client.test.ts`, `engine/claude.test.ts` "UC-37 E7: …"; `ui/app/claude.test.ts` "UC-37 E6 and E7: …" | Partly |
| UC-37 E8 | A conversation that is not there is refused in one word, whatever is asked of it, and nothing runs | `vscode/claude/bridge.test.ts` "UC-37 E8: a conversation that is not there is refused in one word, whatever is asked of it, and nothing runs"; `engine/claude.test.ts` "UC-37 E8: a conversation that is not there, or a message that names none, is refused, and what names none is not asked anywhere" | Proven |
| UC-37 A11 | The sessions open elsewhere are listed under their project with where they run and whether Claude Code works; one is shown from its record, read only, without thinking, tool results or what Claude Code added; sending continues it as a copy in its folder and never writes to it; the bar names the project and branch | `vscode/claude/elsewhere.test.ts` five tests, `vscode/claude/bridge.test.ts`, `vscode/claude/conversation.test.ts`, `vscode/claude/run.test.ts`, `claude/client.test.ts`, `engine/claude.test.ts`, `ui/app/claude.test.ts` two tests, titled "UC-37 A11: …"; e2e "UC-37 A11: a Claude Code session open elsewhere is chosen in the switcher, read with its project, and continued here as a copy" (with a stand-in for Claude Code's files). *Tried once by hand against the real files of Claude Code 2.1.332 on macOS (11 open sessions listed in 20 ms, titles and projects right); not tried in a dev container, nor a copy sent from the real Chrome tab* | Proven |
| UC-37 A10 | The Claude tab is shown only when it is turned on in Settings, and it is off until then; while it is off the service worker answers none of its messages and asks nothing of this computer; turning it off forgets the address and the code | `ui/app/claude.test.ts` "UC-37 A10: the Claude tab is shown only when it is turned on in Settings, and it is off until then"; `engine/claude.test.ts` "UC-37 A10: while the Claude tab is off, the service worker answers none of its messages and asks nothing of this computer", "UC-37 A10: turning the Claude tab off forgets the address and the code in this browser"; e2e `claude.spec.ts` turns it on with a click in Settings | Proven |
| UC-37 rules | Nothing of a conversation is kept in this browser; when the sharing ends, every turn is stopped and the conversations are kept | `engine/claude.test.ts` "UC-37: nothing of a conversation is kept in this browser: …"; `vscode/claude/conversation.test.ts` "UC-37 A6: when the sharing ends, every turn is stopped and the conversations are kept" | Proven |
| rule 15 | VS Code keeps the code only as a hash | `vscode/claude/share.test.ts` "rule 15: the code is not kept, only its hash" | Proven |

## 9. Errors and edge cases that cut across use cases

| Situation | Behaviour |
|---|---|
| The host is closed (Chrome, or VS Code) | Nothing happens until it runs again. At the next read, a review asked for meanwhile is told once; moments more than two days late are not |
| Chrome stops the service worker | Nothing is kept in memory between events: the next alarm starts from storage |
| GitLab cannot be reached | The cache is shown with the moment of the last read; reminders are held |
| The reader cannot read GitLab's answer | "Reader out of date" with the version; nothing is guessed |
| A member has Chrome on two computers, or Chrome and VS Code | Each host reminds once. They do not know of each other, so the member may see a reminder twice |
| A teammate has never opened Balto | They are listed, counted with default hours, can be named as reviewer, and get no reminders |
| The team space cannot be read | The member's own MRs are shown, under "… cannot be read. Showing only your MRs." |
| A file of the team space breaks its schema | It is ignored and named; nothing is guessed from it. The member's own unreadable file is replaced at their next save |
| A write is refused by GitLab | Nothing changed; the row or the sheet says "GitLab did not accept this: …" in GitLab's own words |
| A write needs a GitLab page and none is open (Chrome, no token) | Balto opens a GitLab tab in the background for the write and closes it. If that fails within 10 seconds: "GitLab did not open in a tab for this. Open GitLab, then try again." |
| Two admins publish at the same time | GitLab refuses the second commit; that admin sees the newer version first |
| A dev container is rebuilt (VS Code) | Balto's files in the container are gone: the team is asked again, and what was dismissed or snoozed returns. What is saved for the team is in GitLab |
| Reviewer and author are the same person | Never suggested |
| Daylight saving, or a member in another time zone | Balto keeps Bern time only. A member abroad enters their hours as Bern times |
