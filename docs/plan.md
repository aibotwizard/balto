# Balto: delivery plan

**Status:** draft for team review · 22 November 2026 · updated for the self-hosted version on 26 November 2026
**Read with:** [mission](mission.md), [workflow](workflow.md), [use cases](use-cases.md), [UI and UX specification](ux/README.md), [architecture](architecture/README.md)

## 1. Approach

1. **Measure before changing anything.** Phase 0 is read-only. It gives the team its real numbers for the last 90 days, and a baseline to judge every later phase against.
2. **Ownership first, then automated checks and context, then lanes.** The order follows the strength of the evidence. Naming a reviewer and targeted reminders come from randomized trials, run before agents. Sending AI output to the author first comes from randomized trials at Meta. Landing changes without a reviewer rests on observational data from one company.
3. **One web application for computer and phone.** It is one codebase, installable from the browser, with no native app. Browser push, with the action screen it opens, is the main channel from Phase 1.
4. **We use Balto to build Balto** from Phase 1 (constitution article 16).
5. **Each phase ends with a review of the numbers** and of the constitution, before the next phase starts.
6. **The team's own findings shape the design.** The team found that a sparring partner works for bigger tasks and the next developer for bug fixes and small changes. So the lead chooses per ticket, and Insights compares the modes.
7. **No server connection to GitLab or Jira.** A browser extension reads MR metadata from the pages developers open and sends it to Balto through a token-protected API. So the extension and the API come first, in Phase 0, and every later phase depends on how fresh that data is.
8. **Balto is also the team's experiment.** Neither Google nor Meta has re-tested these practices on agent-written code. Balto reports agent-written MRs separately and compares before and after every change to the working agreement.

## 2. Phases

| Phase | What ships | What changes for the team | Exit criteria |
|---|---|---|---|
| **0 Baseline** | UC-18, UC-19, UC-27, UC-23, UC-24, UC-01, UC-21, UC-04, joining from UC-02, the member list from UC-20, baseline part of UC-13. Web app and browser extension. | Every developer joins through the team's link, creates an API token and installs the extension. Nothing else changes. The team sees its real numbers. | Every developer has joined and connected the extension. All the team's projects are tracked. During working hours, 95% of open MRs were last seen within 30 minutes. Timelines for 90 days of MRs match a hand check of 20 sampled MRs, including MRs that were observed late. Baseline report reviewed by the team. |
| **1 Ownership and unblocking** | UC-02, 03, 05, 06, 07, 08, 09, 10, 12, 22, 25, full UC-13 and UC-20. The web app on computer and phone, installable, with browser push, and the Balto panel in the extension. | Every MR gets a named reviewer. The lead chooses per ticket, on the GitLab page or in the app: sparring partners, a pool, or anyone. "Mark as ready" in GitLab starts the review. Nobody is assigned on a day off. Authors can nudge and reassign. Reviewers have a queue. | No MR without a named reviewer after 10 minutes, for two weeks. No review assigned to someone on time off, for two weeks. Working agreement published. Every team member has push on at least one device, or chose chat or the inbox. |
| **2 Automated checks, context and flow** | UC-11, UC-14, UC-16, chat adapter, stacks, review sessions, limit on open reviews. | The author answers the AI reviewer before a person is asked. MR cards show the ticket's Jira details. Chat announcements replace hand-posted links. | No reviewer is assigned while AI findings are open, for two weeks. Ticket details appear on MR cards without anyone typing them. No review request posted by hand in chat for two weeks. |
| **3 Lanes and verification** | UC-15, UC-17, track record per work type, quarterly satisfaction pulse. | Sensitive changes get two reviewers. Kinds of agent work that have earned it merge without a reviewer and are verified afterwards, if the team and its auditor agree. | Lane rules agreed and mirrored in GitLab approval rules. At least one work type has a 60-day track record before any promotion. Every Low-lane MR is verified or has a recorded waiver. |

If the team prefers chat over browser push, the chat adapter moves from Phase 2 to Phase 1.

## 3. Work packages

Each package is a set of small MRs. IDs are for tracking in Jira.

### Phase 0: Baseline

| ID | Package | Covers |
|---|---|---|
| P0.1 | Repository, verification loop, one Go binary with the web app embedded, one SQLite file, the self-hosting guide (systemd, container, Caddy or Nginx, backups). Until 26 November 2026: the Firebase project held to zero cost. | Architecture C2, [self-hosting guide](deployment/deployment.md), [roadmap](../ROADMAP.md) |
| P0.2 | Public API: observation intake and store, closed schema, idempotency, scoping to team and project | UC-04, UC-24 |
| P0.3 | Timeline engine and working clock, with rule-table and replay tests | UC-04, C4 section 2 |
| P0.4 | Browser extension: page detector, MR overview reader, MR page reader, sync client, scope guard, popup. History import for 90 days. | UC-24, UC-01 |
| P0.10 | API tokens: create with rights and expiry, show once, list, revoke, admin overview, one-step connect from the extension | UC-23 |
| P0.11 | Freshness: last seen on every MR, fresh looks wanted, background refresh, "reader out of date" reporting | UC-04 E3, UC-24 A4–A5, E2 |
| P0.5 | Create a team: its name, the creator's name and picture, member token and join link. The device's list of teams and device links. Replaces sign-in and sessions on 26 November 2026. | UC-18, UC-27 |
| P0.8 | Join link: joining with first name, last name and picture, sharing and rotating the link, GitLab account linking. No approval. | UC-02, UC-19 |
| P0.9 | Base addresses of the self-hosted GitLab and Jira: typed or "Take from current page", page check, sub-path, Chrome access at run time. Projects: tracked from the extension or added in Balto, allocate members, project filter. Member list. Team setup screen. | UC-01, UC-21, UC-20 |
| P0.6 | Baseline report: percentiles, share over 24 working hours, where time went | UC-13 |
| P0.7 | Web app shell, design system from [ux/foundations.md](ux/foundations.md), generated API client | C3 client |

### Phase 1: Ownership and unblocking

| ID | Package | Covers |
|---|---|---|
| P1.1 | Profile and channels. Calendar: working days and hours, time off, team holidays, review windows, team calendar with thin-cover days | UC-02, UC-12 |
| P1.2 | Working agreement with preview against history | UC-03 |
| P1.3 | Reviewer rule for the mode Anyone: next developer per project by reviews assigned today and lately. Reviewer recorded in Balto, with audit log | UC-05 |
| P1.11 | Review plans: Sparring and Pool modes, proposing and accepting partners, which MRs belong to a ticket, stand-ins, prompts, general sparring partner | UC-22, UC-05 A7–A11 |
| P1.13 | Extension: click listeners for "Mark as ready", approve, submit review and merge. Balto panel on the MR page with the review plan choice, the reviewer's actions and "Set as reviewer in GitLab" | UC-25, UC-24 A2 |
| P1.12 | Member management: roles, removal, leaving, effect on held reviews and plans | UC-20 |
| P1.4 | Review queue, MR card, "Needs reviewer" list, take over | UC-06 |
| P1.5 | Acknowledge, commit, hand off | UC-07 |
| P1.6 | "My MRs", nudge, reassign, urgent, hand back | UC-08, UC-10 |
| P1.7 | Escalation scheduler, notification dispatcher, daily digest | UC-09 |
| P1.8 | Installable web app: manifest, service worker, Web Push with buttons where the browser has them, the action screen, the inbox, device registration, the install guide ([ux/notifications.md](ux/notifications.md)) | UC-02, C2 |
| P1.9 | Live updates and offline cache | C3 client |
| P1.10 | Full Insights with health checks, the private personal view, the split by review mode and the project filter | UC-13 |

### Phase 2: Automated checks, context and flow

| ID | Package | Covers |
|---|---|---|
| P2.1 | Ticket details: the extension reads Jira ticket pages. Context on cards and in queue order | UC-14 |
| P2.2 | Insights grouped by ticket and epic | UC-14 |
| P2.3 | Chat adapter: direct messages and one announcement per MR | UC-05, UC-09 |
| P2.4 | Stacks shown as groups, bottom MR highlighted | UC-08 A5, UC-11 A2 |
| P2.5 | Landing: ready-to-merge prompts and merge blockers | UC-11 |
| P2.6 | Review session mode | UC-06 A1 |
| P2.7 | Automated checks gate: the extension reports AI finding counts and the evidence-block flag, author's next action, counts on the reviewer's card | UC-16 |
| P2.8 | Limit on open reviews per person | UC-03, UC-05 |
| P2.9 | Insights: before and after each agreement version, agent MR size trend, abandoned agent MRs, merged despite a critical AI finding | UC-13 A4–A6 |

### Phase 3: Lanes and verification

| ID | Package | Covers |
|---|---|---|
| P3.1 | Lane gates from paths, labels, size and check results; lane and deciding gate on MR cards; two reviewers for Sensitive | UC-15 |
| P3.2 | Flags for deleted tests, changed assertions and changed CI configuration | UC-15 gate 1 |
| P3.3 | Work types and track record: computed from timelines, promotion proposal, daily cap, automatic suspension | UC-15 A3–A5 |
| P3.4 | Verification after merge: named verifier, clock, result, sampling, waiver | UC-17 |
| P3.5 | Optional AI classifier that can only raise a lane | UC-15 A6 |
| P3.6 | Quarterly satisfaction pulse | Mission, success measures |

Durations are not estimated yet. They depend on the open decisions in section 7, most of all how the extension reads GitLab, the chat tool, and how the extension is distributed.

## 4. Phones

| Topic | Plan |
|---|---|
| When | The web app opens on a phone from Phase 0. The phone layout, installing and push ship in Phase 1, because Phase 0 has no notifications. |
| Scope | The same web application and the same screens, in a phone layout, including creating a team, joining through its link, and opening a device link, which a phone can also scan as a QR code. Every screen and every action works on a phone as on a computer. |
| Main value | Answering a notification in seconds: commit to a time, hand off, reassign, choose who reviews a ticket, accept as sparring partner. Checking what blocks you. Marking yourself away. |
| Push | Web Push through the browsers' push services. On an iPhone or iPad it works only with Balto on the Home Screen. Safari shows no buttons on a notification and other browsers two at most, so every notification opens the action screen, where its actions are. A team setting hides MR titles in push messages. See [ux/notifications.md](ux/notifications.md). |
| Reading diffs | Through GitLab's mobile site by deep link. Balto does not show diffs. |
| Installing | From Balto's address, in the browser. No store and no device management. An installed app on an iPhone keeps its own storage, so it is opened once with a device link (UC-27 A1). |
| Network | The phone must reach Balto's API, and GitLab for deep links. Balto runs on the company's own server behind Caddy or Nginx, so whether a phone reaches it, and GitLab, without VPN depends on where that server is (open decisions 4 and 25). |
| Extension | Phones have no extension. A phone shows what the team's computers reported, and every action works. A review approved on a phone is seen by Balto when a computer next looks. |

## 5. How we know it works

Measured at team level, in working hours, against the Phase 0 baseline.

| Measure | Starting target | First measured |
|---|---|---|
| Reviews answered within the response target | 90% | Phase 1 |
| MRs that waited more than 24 working hours | Under 5% | Phase 0 baseline |
| MRs with no named reviewer 10 minutes after becoming ready | None | Phase 1 |
| First-response time and time in review, 75th and 90th percentile | Down from baseline | Phase 0 baseline |
| Approvals with no comments on larger MRs, approvals within a minute, reverts | No increase | Phase 0 baseline |
| Open MRs last seen within 30 minutes, during working hours | 95% | Phase 0 |
| Members with a connected extension | Everyone who uses Chrome | Phase 0 |
| Reminders held because no browser could confirm the MR | Under 5% of due reminders | Phase 1 |
| Reminders sent per person per day | At or under the cap | Phase 1 |
| Reviews assigned to someone on time off or a non-working day | None | Phase 1 |
| Spread of reviews assigned per person per week, among people who were working | Reported, no target yet | Phase 1 |
| The same speed and health numbers per review mode: sparring, pool, anyone | Reported, no target yet | Phase 1 |
| Reviewers assigned while AI findings were still open | None, except urgent MRs | Phase 2 |
| MRs merged despite an open critical AI finding | None | Phase 2 |
| Low-lane MRs neither verified nor waived | None | Phase 3 |

The targets are proposals. The baseline decides whether they are realistic.

## 6. Risks

| Risk | Effect | What we do about it |
|---|---|---|
| The team experiences Balto as surveillance | People ignore or game it | Constitution article 5: no rankings, private individual numbers. The team sets its own agreement. |
| Reminders become noise | People mute the app | Daily cap, edit in place, no reminder on recent activity, review windows. Track reminders per person per day. |
| A wrong reminder is sent on stale data | Loss of trust early on | Freshness check and recheck before sending (constitution article 10). Phase 0 proves timeline accuracy before any reminder exists. |
| Speed is bought with rushed approvals | Quality drops unseen | Health checks shown next to every speed number (constitution article 6). |
| The join link reaches someone outside the team | A stranger joins and sees the team's MR titles | The link is shared only in the team's chat. Admins see every new member in Members, rotate the link, and remove anyone who should not be there (UC-19 E2, UC-20 A5). The server is reachable only inside the company network (open decision 25). Joining is throttled per network address (UC-02 E9). |
| A member's browser loses its storage | The member's token is gone from that device | A device link from another device of theirs (UC-27 A1). Otherwise they join again and an admin removes the old member. |
| A script on Balto's page reads the member token | Someone acts as that member | The web app loads nothing from other origins and the server sends a strict Content-Security-Policy. Removing the member stops every token of theirs. |
| The server's disk or the database file is lost | Stored observations, the source of every timeline, are gone | `balto backup` on a timer, copies kept off the server, and the pepper file kept apart from them ([self-hosting guide](deployment/deployment.md)). Extensions resend the last 24 hours. |
| The calendar is not kept current | Someone on leave is assigned, and the author waits | One-tap "Away now". The missed-target reminder and reassignment still protect the author. Balto reassigns as soon as time off is entered. |
| A sparring partner becomes a bottleneck, or reviews a familiar lead less critically | Bigger tasks wait, or quality drops unseen | A limit of tickets per partner, stand-ins, several partners. Health checks reported per review mode. An independent second reviewer in the Sensitive lane. |
| Leads always pick the same people | Review load concentrates on a few | Review load and assignments per person are visible to the team. Anyone is the default. Balto proposes the partners with the fewest tickets. |
| Nobody's browser has seen an MR for a while | A stale holder is shown and reminders are held | "Last seen" on every MR, a fresh look before each reminder, background refresh while Chrome runs, GitLab's own times on the timeline, replay tests with late observations. |
| GitLab changes its pages in an upgrade | The extension reads nothing, or reads wrongly | All page knowledge sits in the readers. They are tested against saved pages per GitLab version, and report "reader out of date" instead of guessing. Test the extension on a GitLab upgrade before the company rolls it out. |
| Company security does not accept an extension that reads GitLab pages | No data source | Ask before Phase 0. Metadata only, a scope guard, access limited to the GitLab address. Fallback: a server-side connector as one more caller of the same API. |
| Only some developers install the extension | Balto is only as current as those browsers | The member list shows who is connected. Installation by company browser policy. One-step connect. |
| An API token leaks | Someone can send false observations or read MR titles | Tokens expire, are stored as hashes, carry a recognisable prefix, and can be revoked. An admin can exclude a token's observations and rebuild the timelines. |
| Changes happen where no extension sees them: phone, auto-merge at night | Balto learns them late | GitLab's own times correct the timeline. Reminders are held until a browser confirms. |
| Members do not add Balto to their iPhone's Home Screen, or refuse the browser's permission | No push on that phone | First-run setup walks through it and sends a test. The inbox always works. Fall back to chat as the main channel and move the chat adapter to Phase 1. |
| Web Push behaves differently per browser and changes with browser releases | A notification arrives without buttons, or not at all | Buttons are never the only way: the action screen. One end-to-end push test per browser engine. The device list shows each device's push state. |
| Phones cannot reach GitLab | Deep links fail on a phone | "Remind me at my desk" (UC-06 E1). The phone is still useful for actions that do not need GitLab. |
| The evidence predates AI agents | Fixes may work differently for agent-written MRs | Tag agent-authored MRs from Phase 0, report them separately, and compare before and after each agreement change. |
| The auditor does not accept the Low lane | Phase 3 scope shrinks | Ask before Phase 3 starts. Lanes still help by routing sensitive changes to two reviewers. |
| The AI reviewer is noisy | Authors spend their time dismissing findings, and the gate becomes the new wait | Track findings per MR and the share dismissed. The gate times out after 15 minutes, and urgent MRs skip it. The team can switch the gate off in the agreement. |
| The Low lane lets a defect through | Loss of trust in lanes | Earned per work type, capped per day, verified after merge, suspended on the first revert. |
| Verification becomes a second unowned queue | Changes merge and nobody looks | A named verifier and a clock per MR. The lane pauses while verifications are overdue. |

## 7. Assumptions and open decisions

The plan assumes the following. Each item changes part of the plan if it is wrong.

| # | Assumption | What changes if wrong |
|---|---|---|
| 1 | Reviews are read and approved in GitLab; Balto deep-links. | A built-in diff viewer would be a large addition to scope. |
| 2 | A web application in TypeScript, installable, is acceptable for computer and phone. | Client technology only; the use cases stay the same. |
| 3 | One Go binary with one SQLite file, run on the company's own Linux server or in a small container behind Caddy or Nginx, is acceptable for the backend. Until 26 November 2026 this assumption was TypeScript on Cloud Functions for Firebase and Cloud Firestore within the free quotas; superseded by the self-hosted port ([roadmap](../ROADMAP.md)). | Backend technology or the host changes; the use cases stay the same. |
| 4 | One team of roughly 3–10 people, working in several GitLab projects, working in Bern time (Europe/Zurich). A person may be in several teams, as a separate member in each; the device's list switches between them (UC-27). | Cross-team assignment rules would be needed if one review should count across teams. |
| 5 | Developers use Chrome on their computers and may install a company extension. | Other browsers need their own build. With no extension at all, Balto has no MR data. |
| 6 | Company security accepts an extension that reads MR metadata from GitLab pages with the member's own session. | A server-side connector is needed instead, as another caller of the public API. |
| 7 | A phone can reach Balto's server and GitLab. | The phone becomes notifications and actions only, without GitLab deep links. |
| 8 | An AI reviewer runs on MRs in GitLab and posts its findings as resolvable threads from its own account. | The automated checks are the pipeline and the evidence block only (UC-16 A2). |
| 9 | Whoever holds the team's join link may join it, with no sign-in and no approval. The link is shared only inside the team, and the server is reachable only by the company's people. Superseded on 26 November 2026: until then every developer signed in with a verified corporate address through Firebase Authentication, and Balto mailed invitations. | If the company requires sign-in, an optional OIDC way in can be added (ROADMAP.md, O7). If strangers can reach the server, the link alone is too weak. |
| 10 | During working hours, some members have Chrome running, so open MRs are seen often enough. | More reminders are held. Background refresh becomes mandatory, or a server-side connector is added. |
| 11 | Tickets are Jira issues, and MRs carry the Jira key in their title, branch or description. | Leads attach MRs to a review plan by hand (UC-22 A5). |
| 12 | GitLab and Jira are self-hosted, each at one base address, reachable from developers' browsers. Balto's server does not need to reach them, even when it runs inside the company network. | Several GitLab installations per team would need a list of addresses instead of one. |

**Open decisions for the team**

| # | Decision | Needed before |
|---|---|---|
| 1 | **Chat tool.** Slack, Teams or Mattermost? It decides the chat adapter. | Phase 2, or Phase 1 if chat is the main channel |
| 2 | **GitLab version.** Decided on 22 November 2026: the latest release. The readers are tested against gitlab.com, which runs it, and report the version they see. | Decided |
| 3 | **Jira version.** Jira is self-hosted. Which version? Needed only so the extension can read ticket details. | Phase 2 |
| 4 | **Phones.** May Balto be installed from its address on personal phones, or only managed ones? Can phones reach Balto's server without VPN? Which iOS version is the floor (proposed 18.4)? Can phones reach GitLab without VPN? | Phase 1 |
| 5 | **Client and backend technology.** Confirm the installable web app in TypeScript with React and Vite. **Changed on 26 November 2026:** the backend is one Go 1.25 binary with one SQLite file through `modernc.org/sqlite`, its only module, with the web app embedded and the worker in the same process ([roadmap](../ROADMAP.md), architecture decisions). History: D1 changed on 22 November 2026 from Flutter with native apps. The backend went from two processes and PostgreSQL, to one process and SQLite on the pok.app server, to Cloud Functions and Firestore on Firebase on 22 November 2026, and back to one process and SQLite on 26 November 2026. Short polling stays in place of Server-Sent Events for the port (D8, D39; ROADMAP.md O11). | Phase 0 |
| 6 | **Response target.** Is 4 working hours the right starting promise? | Phase 1, after the baseline |
| 7 | **Review plan rules.** On how many tickets one person can be sparring partner (proposed 2). The MR size at which Balto suggests a sparring partner (proposed 400 changed lines). Whether "lately" means the last five working days. With several partners, one per MR or all by default? | Phase 1 |
| 8 | **Compliance.** Are we bound by SOC 2, ISO 27001 or similar? It decides whether the Low lane is possible. | Phase 3 |
| 9 | **Agent-authored MRs.** Do agents open MRs under their own service accounts or under the developer's account? It decides how Balto finds the accountable human. | Phase 0 |
| 10 | **AI reviewer.** Which tool reviews MRs in GitLab, and under which account? | Phase 2 |
| 11 | **Low-lane rules.** Track record, daily cap, verification target and sampling. The proposals are in the [workflow](workflow.md). | Phase 3 |
| 12 | **Who may create teams.** Taken during the port on 26 November 2026 (ROADMAP.md, O12), because the owner asked not to be asked; open to the team's review: anyone who can reach the server, and `--allow-create=false` closes it after the first team. Superseded: until 26 November 2026 this decision was which mail relay sends invitations and join results. Balto now sends no mail. | Decided during the port; open to review |
| 13 | **Access.** Decided on 26 November 2026 with the port: no sign-in. A team's join link is the key. The creator names the team; each person who joins gives their own first and last name and may add a picture. No approval; admins rotate the link and remove members. A device keeps a member token that does not expire; "Use on another device" makes a one-time device link valid for 15 minutes. Taken during the port (ROADMAP.md, O1–O5 and section 8) because the owner asked not to be asked; open to the team's review. Superseded: sign-in through Firebase Authentication with Google or a mailed link (25 November 2026), and Microsoft and a mailed six-digit code (26 November 2026, earlier the same day). | Decided during the port; open to review |
| 14 | **How the extension reads GitLab.** Decided on 22 November 2026 (D28): from GitLab's own interface with the member's signed-in session; the page only says that it is GitLab, its address and the project. | Decided |
| 15 | **Agents and review plans.** The lead can choose in Balto, in the panel on the GitLab page, or through the API. Should an agent set the review plan itself when it opens an MR? | Phase 1 |
| 16 | **Time off.** Is Balto's own calendar enough, or should it later read the HR system or a shared calendar? | After Phase 1 |
| 17 | **Extension distribution and browsers.** A private Chrome Web Store entry, or installation by company policy? Is Chrome enough, or are Edge and Firefox needed? **Meanwhile, since 26 November 2026:** the extension is downloaded as an archive from Balto's own page and loaded unpacked (UC-23 A6). The decision stays open. | Phase 0 |
| 18 | **Security review of the extension.** Who must approve an extension that reads GitLab and Jira pages? | Before Phase 0 |
| 19 | **Background refresh.** May the extension re-read open MRs every ten minutes with no GitLab tab open? Built as UC-24 A5 describes, on by default with a switch per browser, so that T0.24 is testable; the team's answer may still turn the default off or remove it. | Phase 0 |
| 20 | **Setting the reviewer in GitLab.** After a click (proposed), automatically, or never? | Phase 1 |
| 21 | **Who may add a project.** Any member (proposed), or admins only? | Phase 0 |
| 22 | **General sparring partner.** Does it apply to all of a member's tickets without a plan (proposed), or only when they choose Sparring? | Phase 1 |
| 23 | **Token lifetime.** Default 90 days and at most one year (proposed)? | Phase 0 |
| 24 | **Where the server runs and who operates it.** Balto runs on the company's own Linux server or as a small container, so its data stays inside the company. Which machine, who installs and upgrades it, and who is told when it stops? Superseded on 26 November 2026: until then the question was whether data could be stored on Firebase in Google Cloud, region `europe-west1`. | Before Phase 0 |
| 25 | **Balto's address.** Which company host name, for example `https://balto.company.com`, and is it reachable only inside the company network or VPN (proposed)? The address is in every join link and device link, and each extension asks its member for it. Superseded on 26 November 2026: the Firebase address `https://balto-review.web.app` of project `balto-64c06`. | Phase 0 |
| 26 | **Backups.** `balto backup <file>` writes a consistent copy while Balto runs. Where are the copies kept, how many, and who checks a restore once? The pepper file is kept with them but apart, because without it no token and no link works. Superseded on 26 November 2026: backups within Firebase's free quotas. | Phase 0 |
| 27 | **Billing account and cut-off.** Superseded on 26 November 2026: Balto has no cloud bill any more. It needs one small server, which the company already runs. | No longer needed |
| 28 | **Phone restrictions.** Decided on 22 November 2026: none. Every screen and every action works on a computer and on a phone. Only the extension is tied to Chrome on a computer. | Decided |
| 29 | **Daily digest.** Is it pushed to every member, or only shown in the inbox and, from Phase 2, posted in chat (proposed)? | Phase 1 |
| 30 | **Words and storage of the port.** Taken during the port on 26 November 2026 because the owner asked not to be asked; open to the team's review. The words "team" and "project" stay (O1). One SQLite file for all teams, every record carrying its team (O8), kept as JSON documents in one table behind the same store port the TypeScript backend used (P1); one Go application package (P2). One extension install talks to one Balto address with one token (O10). No GitLab connector on the server (O6) and no OIDC (O7). | Decided during the port; open to review |
