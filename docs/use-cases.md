# Balto: use cases

**Status:** draft for team review · 22 November 2026 · access rewritten for the self-hosted version on 26 November 2026
**Read first:** [mission](mission.md) and [constitution](constitution.md). The technical design is in [architecture](architecture/README.md). The screens are in the [UI and UX specification](ux/README.md).

This document describes what people do with Balto and how Balto behaves, including alternative flows and errors. Balto's servers do not connect to GitLab or Jira. A browser extension reads MR metadata from the GitLab pages its user opens and sends it to Balto's API (UC-23 to UC-25). The [workflow](workflow.md) shows the steps of a review end to end, and the [evidence](evidence-google-meta.md) behind them. Every feature must trace back to a use case ID in this file. The diagrams use Mermaid, which GitLab renders natively.

## 1. Actors and systems

| Actor | Kind | What they want |
|---|---|---|
| **Author** | Person | Get an MR merged without chasing people. For an MR written by an agent, the author is the *accountable human*: the person directing the agent. |
| **Reviewer** | Person | Know what to review next, and review it without being interrupted all day. |
| **Team admin** | Person | Create the team, share and rotate its join link, connect the tools, manage projects, members and the working agreement. The person who creates the team is its first admin. Any member can be made one. |
| **Scheduler** | Balto itself | Fires timers: reminders, escalation, digest, requests for a fresh look. |
| **Browser extension** | Part of Balto | Runs in a member's Chrome. Reads MR metadata from the GitLab pages that member can see, and sends it to Balto's API with the member's token. |
| **External application** | Software | Any program that calls Balto's API with a member's token. The browser extension is the first one. |
| **GitLab** | External system | The company's own, self-hosted GitLab. Where MRs, approvals, pipelines and discussions live. Balto's servers never connect to it. The extension reads it in the member's browser. |
| **Jira** | External system | The company's own, self-hosted Jira. Where tickets live. Balto's servers never connect to it. The extension reads the ticket key and link from GitLab, and ticket details when a member opens the ticket. |
| **Chat tool** | External system | Carries direct messages and one announcement per MR. |
| **Push services** | External system | The browsers' push services (Apple, Google, Mozilla). They deliver Web Push to a member's browser or installed app. |
| **AI reviewer** | External system | An AI code-review tool that posts findings on MRs in GitLab. The extension counts its findings on the MR page. Balto runs no model itself. |

Balto has no identity provider and sends no mail. A person is a member of a team because they opened its join link; their device keeps the member token that proves it (UC-02, UC-27).

Every person is both author and reviewer. The roles describe which side of an MR they are on. The developer who registers a ticket and opens its MRs is its **lead**. The lead chooses who reviews the ticket (UC-22).

## 2. Core concepts

| Term | Meaning |
|---|---|
| **Team** | The people who review each other's work, with their projects and one working agreement. Anyone who can open Balto creates one (UC-18); people join it through its join link (UC-02). |
| **Member** | A developer in a team, with a first name and a last name that are unique in the team, and an optional picture. Balto keeps no contact details of a member. |
| **Project** | A GitLab project the team tracks. A team has several. Members are allocated to projects, and only allocated members review there. |
| **Base address** | The address under which the company's GitLab, or Jira, is installed, for example `https://gitlab.company.com` or `https://dev.company.com/jira`. Set once per team. The extension works only there. |
| **API token** | A secret a member creates in their settings so that an application, such as the browser extension, can call Balto's API as that member. It starts with `balto_`, has rights and an expiry, and can never do more than its member. |
| **Observation** | What an extension saw of an MR at one moment: state, people, pipeline, and the times GitLab recorded for each step. Balto stores every observation unchanged and derives the timeline from them. |
| **Last seen** | When an MR was last observed. A reminder needs an observation younger than 30 minutes. |
| **Join link** | The team's link, for example `https://balto.company.com/join/<team>#<secret>`. Whoever opens it can join the team. The secret is after the `#`, so it never reaches a server log. Any member copies it from Settings; an admin can rotate it, and the old one stops working (UC-19). |
| **Member token** | The secret a device holds for one member of one team, starting with `bm_`. The web app sends it with every call. It does not expire; it stops working when the member leaves, is removed, or forgets that device. Balto stores only its hash. |
| **Device list** | The teams this browser has created or joined, kept in the browser with each team's name, the member's name and picture, the member token and the join link. Balto's start page shows it (UC-27). |
| **Device link** | A one-time link that opens Balto on another device as the same member. It works once, for 15 minutes (UC-27 A1). |
| **Avatar** | A member's picture: PNG, JPEG or WebP, resized in the browser to 128 by 128, at most 64 KB. Without one, Balto shows the member's initials. |
| **Holder** | The one person (or the pipeline) whose move it is on an MR right now. |
| **Timeline** | The history of an MR as a sequence of intervals, each attributed to a holder. All metrics come from it. |
| **Working hours** | Each person's own schedule, in Bern time: the days they work for this team and the hours on those days. Clocks pause outside the holder's working hours. |
| **Time off** | Days or part of a day a member is not working: holiday, sick leave, other. No reviews are assigned and clocks pause. |
| **Ticket** | A Jira issue and the MRs that carry its key. |
| **Lead** | The developer who registered a ticket and opens its MRs. The lead chooses the ticket's review plan (UC-22). |
| **Review plan** | The lead's choice of who reviews a ticket's MRs. It has one of three modes: Sparring, Pool or Anyone. |
| **Sparring partner** | A teammate the lead names to review every MR of a ticket, so the context is built once. A ticket can have one or several. |
| **Pool** | A set of people the lead names for a ticket. Balto picks one of them for each MR. |
| **General sparring partner** | A member's standing partner, set once in their settings. Used for the tickets they lead that have no review plan. |
| **Next developer** | The free member with the fewest reviews assigned today, then lately. Picked from the pool, or from everyone in the project when the mode is Anyone. |
| **Response target** | The team's promise for a reviewer's first response. Default: 4 working hours. Google's published norm is one business day at most. |
| **Response** | A submitted review, an approval, a request for changes, a commitment ("I'll review by 15:00"), or a hand-off. Opening the MR is not a response. |
| **Time in review** | Total time a reviewer held the MR, summed over all rounds. Hand-offs and commitments do not reset it. |
| **Round** | One pass of review. A new round starts when the author hands the MR back after changes. |
| **Accountable human** | The person directing an agent that wrote an MR. For an MR opened by a bot or service account, the MR's assignee. |
| **Working agreement** | The team's own settings: response target, review plan rules, reminder timing, caps. |
| **Availability** | Available, At capacity, or Away. Away comes from the calendar: time off or a non-working day. Assignment and reminders respect it. |
| **Stack** | A chain of MRs where each targets the branch of the one below. The bottom MR blocks the rest. |
| **Automated checks** | The pipeline, the AI reviewer's findings and the evidence block. The author answers them before any person is asked to review (Phase 2). |
| **AI finding** | One comment thread from the AI reviewer. Balto stores how many are open, never their text. |
| **Lane** | Which human review an MR needs: Standard (one reviewer), Sensitive (two), or Low (none before merge). A filter of gates decides it (Phase 3). |
| **Work type** | A repeatable kind of agent work with its own MR label, for example dependency updates. A work type can earn the Low lane with a track record. |
| **Verification** | A named person's check of a Low-lane MR after it merged. |

## 3. MR lifecycle: who holds the MR

```mermaid
stateDiagram-v2
    state "Draft" as Draft
    state "Automated checks" as Checks
    state "Needs reviewer" as NeedsReviewer
    state "Waiting for review" as WaitingReview
    state "With author" as WithAuthor
    state "Ready to merge" as Ready
    state "Merged" as Merged
    state "Awaiting verification" as Verify
    state "Closed" as Closed

    [*] --> Draft
    [*] --> Checks: opened as ready
    Draft --> Checks: marked ready
    Checks --> WithAuthor: pipeline failed, AI findings open or evidence missing
    Checks --> NeedsReviewer: answered, no named reviewer
    Checks --> WaitingReview: answered, reviewer named
    Checks --> Ready: answered, Low lane
    NeedsReviewer --> WaitingReview: reviewer assigned
    WaitingReview --> WaitingReview: handed off or reassigned
    WaitingReview --> WithAuthor: changes requested or comments submitted
    WaitingReview --> Ready: all required approvals given
    WithAuthor --> WaitingReview: author hands back
    WithAuthor --> Checks: new push
    WithAuthor --> NeedsReviewer: findings dismissed without a push
    Ready --> WithAuthor: pipeline failed or merge conflict
    Ready --> WaitingReview: approvals reset by a push
    Ready --> Merged
    Merged --> Verify: Low lane
    Verify --> [*]: verified, or concern recorded
    Merged --> [*]
    Draft --> Closed
    WaitingReview --> Closed
    WithAuthor --> Closed
    Closed --> [*]
```

| State | Holder | Clock | Balto's job |
|---|---|---|---|
| Draft | Author | None | Track quietly. No reminders. |
| Automated checks | Pipeline and AI reviewer | None | Wait for the extension to report the results (UC-16). |
| With author | Author | Stale after 24 working hours | Show the author what is needed: answer AI findings, add evidence, fix the pipeline, address review comments. Remind the author, not the reviewer. |
| Needs reviewer | Nobody | Unowned time | Assign a reviewer within 5 minutes (UC-05). |
| Waiting for review | Each reviewer whose approval is still needed | Response target, then time in review | Queue it, remind, offer reassignment. |
| Ready to merge | Author | Stale after 24 working hours | Tell the author. Flag anything that blocks the merge. |
| Merged | — | — | Close the timeline, clean up messages. |
| Awaiting verification | The named verifier | Verification target | Low lane only: queue it for the verifier, remind, record the result (UC-17). |
| Closed | — | — | Close the timeline. |

Rules that apply everywhere:

- **The review clock starts when the automated checks are answered**: the pipeline is green, no AI finding is open and the evidence block is present. It does not start at creation, so agent drafting time and machine feedback do not count as waiting on a person.
- **A person is asked to review only after the author has answered the automated checks.** Meta's randomized trials found that AI output shown to reviewers slowed them down, and shown to authors only it did not.
- **Who reviews follows the ticket's review plan.** The lead chooses sparring partners, a pool, or anyone (UC-22). With no plan, which is normal for bug fixes and small changes, the MR goes to the next developer (UC-05).
- When several approvals are required (a code owner, or the Sensitive lane), each pending approver is a holder with their own clock.
- For an MR opened by a bot or service account, the accountable human is the MR's assignee.
- **Balto knows what its members' browsers have seen.** Every MR shows when it was last seen. Clocks use the times GitLab recorded for each step, so a change seen late is still timed correctly.
- **The named reviewer lives in Balto.** When GitLab shows a reviewer, Balto follows it. When Balto names one, the extension offers to set it in GitLab.
- Before Phase 2, the automated checks are the pipeline only. Before Phase 3, every MR is in the Standard lane and nothing is verified after merge.

## 4. Use cases

### 4.1 Use case diagram

```mermaid
flowchart LR
    author["Author"]
    reviewer["Reviewer"]
    admin["Team admin"]
    scheduler["Scheduler"]

    subgraph balto["Balto"]
        uc01(["UC-01 Set the GitLab and Jira addresses"])
        uc02(["UC-02 Join a team through its link"])
        uc03(["UC-03 Define the working agreement"])
        uc04(["UC-04 Track an MR and its holder"])
        uc05(["UC-05 Name the reviewer by the review plan"])
        uc06(["UC-06 Work the review queue"])
        uc07(["UC-07 Acknowledge or hand off"])
        uc08(["UC-08 See what blocks me and unblock it"])
        uc09(["UC-09 Escalate overdue reviews"])
        uc10(["UC-10 Hand an MR back after changes"])
        uc11(["UC-11 Land an approved MR"])
        uc12(["UC-12 Set working days and time off"])
        uc13(["UC-13 Review team health"])
        uc14(["UC-14 Use Jira context"])
        uc15(["UC-15 Route by risk lane"])
        uc16(["UC-16 Answer the automated checks first"])
        uc17(["UC-17 Verify a change after merge"])
        uc18(["UC-18 Create a team"])
        uc19(["UC-19 Share and rotate the join link"])
        uc20(["UC-20 See and manage members"])
        uc21(["UC-21 Manage projects"])
        uc22(["UC-22 Choose who reviews a ticket"])
        uc23(["UC-23 Create and manage API tokens"])
        uc24(["UC-24 Keep MRs up to date from the browser"])
        uc25(["UC-25 Start the review from the GitLab page"])
        uc26(["UC-26 Add an MR by hand"])
        uc27(["UC-27 Return to my teams on this device"])
    end

    ext["Browser extension"]
    gitlab["GitLab pages"]
    jira["Jira pages"]
    channels["Chat and push"]

    admin --- uc18
    admin --- uc19
    admin --- uc20
    admin --- uc21
    admin --- uc01
    admin --- uc03
    admin --- uc15
    author --- uc02
    author --- uc26
    author --- uc27
    author --- uc08
    author --- uc10
    author --- uc11
    author --- uc12
    author --- uc13
    author --- uc16
    author --- uc22
    author --- uc23
    author --- uc25
    reviewer --- uc02
    reviewer --- uc27
    reviewer --- uc06
    reviewer --- uc07
    reviewer --- uc12
    reviewer --- uc13
    reviewer --- uc17
    reviewer --- uc22
    reviewer --- uc23
    scheduler --- uc04
    scheduler --- uc05
    scheduler --- uc09

    uc24 --- ext
    uc25 --- ext
    uc01 --- ext
    ext --- gitlab
    ext --- jira
    uc05 --- channels
    uc08 --- channels
    uc09 --- channels
    uc22 --- channels
```

### 4.2 Catalogue

| ID | Use case | Primary actor | Computer | Phone | Phase |
|---|---|---|---|---|---|
| UC-01 | Set the base addresses of GitLab and Jira, and import history | Team admin | Yes, and in the extension | Yes, typed. "Take from current page" and the import need the extension. | 0 |
| UC-02 | Join a team through its link | Any developer | Yes | Yes | 0 joining, 1 profile |
| UC-03 | Define the working agreement | Team admin | Yes | Yes | 1 |
| UC-04 | Track an MR and its holder | Scheduler | — | — | 0 |
| UC-05 | Name the reviewer according to the review plan | Scheduler | — | — | 1 |
| UC-06 | Work the review queue | Reviewer | Yes | Yes | 1 |
| UC-07 | Acknowledge or hand off | Reviewer | Yes | Yes, from the notification | 1 |
| UC-08 | See what blocks me and unblock it | Author | Yes | Yes | 1 |
| UC-09 | Escalate overdue reviews | Scheduler | — | — | 1 |
| UC-10 | Hand an MR back after changes | Author | Yes | Yes | 1 |
| UC-11 | Land an approved MR | Author | Yes | Yes | 2 |
| UC-12 | Set working days, time off and availability | Any member | Yes | Yes | 1 |
| UC-13 | Review team health | Any member | Yes | Yes | 0 baseline, 1 full |
| UC-14 | Use Jira context | Any member | Yes | Yes | 2 |
| UC-15 | Route by risk lane | Team admin, Scheduler | Yes | Yes | 3 |
| UC-16 | Answer the automated checks first | Author | Yes | Yes | 2 |
| UC-17 | Verify a change after merge | Reviewer | Yes | Yes | 3 |
| UC-18 | Create a team | Team admin | Yes | Yes | 0 |
| UC-19 | Share and rotate the join link | Any member, Team admin | Yes | Yes | 0 |
| UC-20 | See and manage team members | Any member, Team admin | Yes | Yes | 0 list, 1 full |
| UC-21 | Manage projects | Team admin | Yes | Yes | 0 |
| UC-22 | Choose who reviews a ticket: sparring partners, a pool, or anyone | Author as lead, Reviewer | Yes | Yes | 1 |
| UC-23 | Create and manage API tokens | Any member | Yes | Yes | 0 |
| UC-24 | Keep MRs up to date from the browser | Browser extension | Chrome extension | — | 0 |
| UC-25 | Choose the reviewer and start the review from the GitLab page | Author | Chrome extension | — | 1 |
| UC-26 | Add an MR and record its steps by hand, without the extension | Any member | Yes | Yes | 0 |
| UC-27 | Return to my teams on this device | Any member | Yes | Yes | 0 |

A new team does these in order: create the team (UC-18), share its join link in the team's chat (UC-19), and each developer joins through it (UC-02). Each developer creates a token and connects the extension (UC-23). The admin sets the base addresses of GitLab and Jira, by hand or with "Take from current page" (UC-01). Projects and MRs appear as the extensions report them (UC-21, UC-24). Without an extension, members add MRs by their link and record their steps by hand (UC-26).

### 4.3 The main path, end to end

```mermaid
sequenceDiagram
    actor Author
    participant GitLab
    participant Ext as Browser extension
    participant Balto
    actor Reviewer

    Author->>GitLab: Click "Mark as ready"
    Ext->>GitLab: Read the MR from the page
    Ext->>Balto: Observation: ready, checks answered
    Note over Balto: No named reviewer after 5 minutes.<br/>Pick by the ticket's review plan
    Balto->>Reviewer: One notification with size and time left
    Balto->>Author: Ana is reviewing
    Ext->>GitLab: Show Balto's panel on the MR page
    Reviewer->>Balto: Open queue, pick the MR
    Reviewer->>GitLab: Review and approve
    Ext->>Balto: Observation: approved
    Balto->>Author: Ready to merge
    Balto->>Reviewer: Next MR in your queue
    Author->>GitLab: Merge, or auto-merge already set
    Ext->>Balto: Observation: merged
    Note over Balto: Close timeline, strike chat message
```

### 4.4 Detailed use cases

Each use case lists the main flow, then alternative flows (A) and errors (E).

---

#### UC-01 Set the base addresses of GitLab and Jira, and import history

- **Actor:** Team admin
- **Trigger:** First-time setup, or the company moves GitLab or Jira
- **Precondition:** The team exists (UC-18). For "Take from current page", the admin's extension is connected (UC-23).
- **Why:** GitLab and Jira are the company's own installations at addresses Balto cannot know. The extension must be told where they are, and it works nowhere else.

**Main flow: take from current page**

1. The admin opens any page of the company's GitLab in Chrome and opens the extension's popup.
2. The admin clicks "Take from current page" next to "GitLab address".
3. The extension checks that the page really is GitLab, works out the base address, including a sub-path such as `/gitlab` when GitLab is installed under one, and shows it: "Use `https://gitlab.company.com` as your team's GitLab?".
4. The admin confirms. Chrome asks the admin to allow the extension on that address, and the admin allows it.
5. The extension saves the address for the team through the API. Every member's extension picks it up at its next check-in.
6. The admin repeats steps 1–5 on a Jira page for the Jira address. Jira is optional.
7. The admin opens a project's MR overview. The extension offers to track the project and reports its open MRs (UC-21, UC-24).
8. The admin chooses "Import history" in the extension. It reads the MRs merged in the last 90 days with the times of each step, through the admin's browser, in portions, while Chrome runs. No GitLab tab needs to stay open.
9. Balto shows a baseline report: current first-response time, time in review, and share of MRs that waited more than 24 working hours.

**Alternative flows**

- **A1 Typed by hand.** The admin types the two addresses in Balto's team setup, or in the extension's options. The extension checks an address the first time it sees a page there, and reports if it is not GitLab or not Jira.
- **A2 A member's extension, address already set.** On the member's first visit to the address, the extension asks once: "Allow Balto on `https://gitlab.company.com`?". One click, and Chrome's own permission question. Nothing has to be typed.
- **A3 A member clicks "Take from current page" before any address is set.** The address is sent as a proposal. An admin confirms it with one click in a notification. Until then the extension sends nothing.
- **A4 Optionally the admin names the GitLab account the AI reviewer posts from** (UC-16).
- **A5 Any member imports history.** The history of a project can be imported by any member who can see it in GitLab.
- **A6 The address changes.** The admin sets the new one the same way. Balto asks whether it is the same installation at a new address: if yes, the projects and their history are kept. Every extension asks its user to allow the new address.

**Errors**

- **E1 The current page is not GitLab, or not Jira.** The extension says so and saves nothing. It tells GitLab and Jira apart by what the page states about itself, not by the address.
- **E2 The current page is a browser page, a file, or a page the extension may not read.** The button is disabled, with the reason.
- **E3 The member refuses Chrome's permission question.** The extension stays off for that address and says how to allow it later.
- **E4 A typed address is malformed, or has no `https://`.** Refused. An address with `http://` is accepted only after a warning that tokens and MR titles would travel unprotected.
- **E5 A typed address turns out not to be GitLab.** The extension reports it on the first page it sees there. The admin is asked to correct it. Nothing is sent meanwhile.
- **E6 The same address is already used by another team.** Allowed. Each team tracks its own projects on it (UC-21 E1).
- **E7 The history import is interrupted** (Chrome closed, GitLab slows the requests, Balto cannot be reached). It continues from the portion after the last one sent, the next time it can. The baseline is marked "partial" until it completes.
- **E8 The member cannot see a project in GitLab.** It is not imported. Balto only ever knows what its members can see.
- **E9 The address is only reachable inside the company network or VPN.** Nothing special is needed: the extension reads GitLab from the member's browser, which is inside. Balto's servers never open the address.

**Rules**

- A base address is the scheme, the host, an optional port and an optional sub-path. No trailing slash, no page path.
- The extension holds no built-in list of addresses and asks Chrome for access only to the ones the team has set.
- Setting or changing an address is recorded with the admin who did it.

**Result:** The team's extensions know where GitLab and Jira are, and work only there. MRs are tracked read-only. Balto's servers hold no GitLab or Jira credentials and never contact either address.

---

#### UC-02 Join a team through its link

- **Actor:** Any developer
- **Trigger:** A teammate shared the team's join link, for example in the team's chat (UC-19)
- **Precondition:** The team exists (UC-18) and the link is its current one

**Main flow**

1. The developer opens the join link, `https://<Balto's address>/join/<team>#<secret>`. The browser keeps the secret after the `#`, so it never reaches a server, a proxy or a log.
2. The web app sends the team and the secret to Balto, which answers with the team's name and how many members it has: "Join Payments: 6 members".
3. The developer types their first name and last name, and may choose a picture. The browser resizes the picture to 128 by 128 before sending it.
4. Balto adds them to the team as a member, allocates them to all of the team's projects, and answers with a new member token. The device keeps the token, the team's name, the member's name and picture, and the join link in its device list (UC-27). The members of the team see the new name in Members.
5. The first time, the member confirms their working days and hours in Bern time, prefilled with Monday to Friday, 09:00 to 17:00 (UC-12).
6. The member chooses notification channels: push in this browser (the browser asks for permission and Balto registers the device), chat direct message, or both.
7. The member connects the browser extension, which also tells Balto their GitLab username (UC-23).
8. Balto opens the home screen: "Waiting on me" and "My MRs".

**Alternative flows**

- **A1 No push.** The member skips push. Chat and the in-app inbox are used.
- **A2 Second device.** The member opens Balto on another device with a device link (UC-27 A1). Notifications go to every device with push on, and clear as the notification ladder describes (section 5). Opening the join link on the other device instead creates a second member, whom an admin can remove (UC-20 A5).
- **A3 The device is already in the team.** When the device list holds the team the link opens, Balto opens the team instead of joining it a second time.
- **A4 Forget this device.** The member ends this device's member token. The member stays in the team, with their other devices. The device removes the team from its list.
- **A5 Installing on a phone.** On an iPhone or iPad, push works only when Balto is on the Home Screen. Setup shows the steps. The installed app keeps its own storage, so the member opens a device link in it once (UC-27 A1). On Android and on a computer installing is optional.
- **A6 Test notification.** The member sends a test to the device they are using, to check that push arrives.
- **A7 A picture later.** The member adds, changes or removes their picture, and changes their name, in Settings at any time.

**Errors**

- **E1 The link does not work.** The team does not exist, the secret is wrong, or an admin rotated the link (UC-19 A2). Balto gives one answer for all three, `link_invalid`: "This link does not work any more. Ask a teammate for the current one." It never says whether the team exists, and shows nothing about it.
- **E2 The name is taken.** Another active member of the team has the same first and last name, compared without regard to case. Balto refuses with `name_taken`, and the developer adds something that tells them apart, for example a middle initial.
- **E3 The picture is refused.** It is larger than 64 KB, is not PNG, JPEG or WebP, or its first bytes do not match the type it claims. Balto refuses with `avatar_invalid`. The developer can join without a picture and add one later.
- **E4 Push permission refused in the browser.** Balto uses chat and the in-app inbox, and Settings shows "Push is off" with how to allow it in the browser's settings.
- **E5 No working channel at all.** The member sees a warning, and the admin sees them listed as "unreachable", because reminders to them would go nowhere.
- **E6 The member was removed from the team, or left it.** Their member tokens stop working. The next call from a device answers 401, and the device removes the team from its list and returns to the start page. They can join again through the current link, as a new member.
- **E7 A name is empty or longer than 100 characters**, after spaces at either end are removed. Refused, naming the field.
- **E9 Too many tries from one network address.** From one network address Balto accepts at most 60 requests a minute made without a member token or an API token it knows: creating a team, the preview, joining, opening a device link, and calls to the public API with an unknown token. It accepts at most 20 wrong secrets an hour: join links and device links that do not work. Beyond that it answers 429, "Too many tries. Wait a few minutes.", with the wait in `Retry-After`, and reads nothing from its database for that request. Behind Caddy or Nginx the address is the last entry of `X-Forwarded-For`, when Balto was started with `--trust-proxy`. IPv6 addresses count by their /64 network. The limits are kept in memory by the running server; they guard against a script, not a person, and are off in a local run (`--dev`).

**Rules**

- Balto stores no password and no contact details. Whoever holds the join link can join: the link is the key, and it is shared only inside the team.
- Balto stores the join secret and every member token only as a hash, keyed with the server's pepper.
- A member token identifies the member and therefore the team. Balto never trusts a team named in an address or a body without a member token of that team.

---

#### UC-03 Define the working agreement

- **Actor:** Team admin, after the team has agreed the values
- **Trigger:** Setup, or a retro decides to change something

**Main flow**

1. The admin opens the agreement and sets:
   - response target (default 4 working hours)
   - review plan rules: on how many tickets one person can be sparring partner at once (proposed 2), and the MR size above which Balto suggests a sparring partner (proposed 400 changed lines)
   - escalation buffer after a missed target (default 2 working hours)
   - reminder cap per person per day (default 3)
   - digest time and the pre-weekend check time
   - limit on open reviews per person (proposed default 5)
2. Balto previews the effect against the last 30 days: "71% of reviews would have met this target; about 4 reminders a day would have been sent."
3. The admin publishes. All members are told what changed.
4. The new agreement applies to reviews requested after publishing. The change is kept in a history, and Insights can compare the weeks before and after each version (UC-13 A5).

Who reviews is not a team-wide setting. The lead chooses it per ticket: sparring partners, a pool, or anyone (UC-22). The team found that a sparring partner works well for bigger tasks, and the next developer for bug fixes and small changes, so Anyone is the default.

**Alternative flows**

- **A1 Optional limit on open MRs awaiting review per author.** When an author goes over it, Balto shows "Review before requesting more" with their queue. It is a prompt, not a block. The report notes this idea is untested on agentic teams, so it is off by default.
- **A2 Per-project override.** A project can have its own response target, for example a slower one for an archive repository.

**Errors**

- **E1 Invalid values** (target of zero, buffer longer than a week). Rejected with the allowed range.
- **E2 The rules leave nobody eligible** (for example a limit of zero open reviews). Balto refuses to publish and explains which rule causes it.

---

#### UC-04 Track an MR and its holder

- **Actor:** Scheduler
- **Trigger:** An observation of an MR arrives through the API (UC-24), or a member acts in Balto

**Main flow**

1. Balto checks the API token and that the MR's project is tracked by the caller's team. It stores the observation unchanged, with the member who sent it.
2. If Balto does not know the MR yet, it creates it.
3. If nothing differs from the latest observation of that MR, only "last seen" is updated.
4. Otherwise Balto works out the MR's state and holder using the rules in section 3. It uses the times GitLab recorded for each step, such as "marked ready" or "approved", not the time the observation arrived.
5. If the holder changed, Balto closes the previous interval on the timeline and opens a new one. Clocks start or stop according to the new holder's working hours.
6. Open screens update live. Notifications are scheduled according to the ladder (section 5).

**Alternative flows**

- **A1 Draft MR.** Tracked and shown under "Drafts". No clocks and no reminders.
- **A2 MR opened by an agent's service account.** The accountable human is the MR assignee. The MR is tagged "agent-authored" so analytics can separate it.
- **A3 Author who is not a member of the team.** The MR is tracked and gets a reviewer. Balto cannot reach the author, so the MR is listed under "Authors outside the team" for the admin.
- **A4 A change seen late.** An MR was approved yesterday evening and is seen this morning. The timeline is corrected with GitLab's times. Reminders that would have fired in between are not sent afterwards.
- **A5 An action in Balto.** A hand-off, a commitment or a reassignment is stored as an event of its own and enters the timeline like an observation.

**Errors**

- **E1 Missing, expired or revoked token.** The request is refused (UC-23 E1).
- **E2 Duplicate or out-of-order observations.** Processing is idempotent. An observation older than the stored one, by GitLab's update time, is kept but does not change the state.
- **E3 Nobody has seen the MR for a while.** The MR shows "last seen 2 h ago". Before a reminder, Balto asks the extensions for a fresh look (UC-24 A4). **No reminder is sent on an observation older than 30 minutes**, so nobody is chased for something they already did.
- **E4 Two extensions disagree.** The observation with the newer GitLab update time wins.
- **E5 Agent-authored MR with no assignee.** The holder is "nobody". The MR appears in "Needs owner" and the admin is notified.
- **E6 The observation is invalid** (another GitLab address, a project the team does not track, missing fields). It is refused with the reason and logged against the token.

---

#### UC-05 Name the reviewer according to the review plan

- **Actor:** Scheduler
- **Trigger:** An MR is ready, its automated checks are answered (UC-16), and it has had no named reviewer for 5 minutes
- **Precondition:** A published working agreement

**Main flow**

1. Balto looks up the review plan (UC-22): the plan for this MR, otherwise the plan of its ticket, otherwise the lead's general sparring partner (UC-22 A11). With none of these, the mode is Anyone.
2. Balto picks the reviewer by the plan's mode.

   | Mode | Reviewer |
   |---|---|
   | **Sparring** | The sparring partner. With several partners: the one with the fewest open reviews on this ticket, or all of them when the lead asked for that. |
   | **Pool** | The next developer among the people in the pool. |
   | **Anyone** | The next developer among everyone allocated to the MR's project (UC-21). |

3. The **next developer** is chosen like this. Balto lists the people who are free to take the MR: they are allocated to the project, their GitLab username is known, they are not the author or the accountable human, are not on time off or a non-working day, are not At capacity, and are below the limit of open reviews (UC-12). Among them it picks the one with the fewest reviews assigned today. Ties go to the one with the fewest in the last five working days, then to the one assigned longest ago.
4. Balto records that person as the MR's reviewer. On the MR's page in GitLab the extension shows them and offers one click to set them as reviewer there too (UC-25).
5. The reviewer gets one notification with size, pipeline state, the time left on the target and the reason they were picked: "You are Sam's sparring partner on PAY-123", "You are in the pool for PAY-123" or "You are next". It is delivered at their next working moment.
6. The author is told "Ana is reviewing".
7. If the team uses a chat channel, Balto posts one message for the MR naming the reviewer. Later changes edit that message.

**Alternative flows**

- **A1 The author already chose a reviewer in GitLab.** The extension reports it and Balto does not override it. The clock starts and steps 5–7 follow.
- **A2 A link was posted in chat with no reviewer set.** Same as the main flow. This is the case Balto exists to remove.
- **A3 A code owner approval is required.** Balto prefers an eligible code owner as reviewer. If none is available, it assigns a normal reviewer and shows the code owner approval as a separate pending item with its own holder.
- **A4 The next developer is outside working hours and another free person is working now.** Balto picks the one who is working.
- **A5 The automated checks are still running or not yet answered.** Assignment waits. The holder is the pipeline or the author (UC-16).
- **A6 Sensitive lane (Phase 3).** Balto names two reviewers: the one the plan gives, and the next developer of the project as an independent second. Each holds the MR with their own clock.
- **A7 Every sparring partner is off for longer than the response target.** The MR goes to the next developer of the project as a stand-in for this MR. The card says "Standing in for Ana" and links the ticket's earlier MRs. The plan keeps its partners.
- **A8 The sparring partner is At capacity or at the limit of open reviews.** The MR still goes to the partner. Sparring reviews count towards the limit, and the partner is not picked as next developer until they are below it.
- **A9 A larger MR under the mode Anyone.** When the MR is over the team's hint size, or is the third open MR of the same ticket, Balto asks the lead "Name a sparring partner for this ticket?". It is a prompt, not a block. The MR goes to the next developer if the lead does nothing.
- **A10 Someone about to go on time off.** A member whose time off starts before they could use the response target is not picked.
- **A11 Nobody in the pool is free.** The MR goes to the next developer of the project as a stand-in, and the lead is told.

**Errors**

- **E1 Nobody is eligible.** The MR stays in "Needs reviewer". The author and admin are told who is back first and when, and the author can choose to assign someone marked At capacity anyway. Balto tries again by itself when that person is back, and whenever the calendar, the roster or the agreement changes.
- **E2 GitLab later shows a different reviewer** than the one Balto named. Balto follows GitLab: that person becomes the named reviewer and the earlier one is told. Whoever was named last counts: a member who takes the MR over in Balto afterwards (UC-06 A5) is its reviewer until GitLab's reviewer field changes again.
- **E3 The picked person cannot approve in that project.** They hand off with "wrong person" (UC-07 A3). Balto picks again and asks the admin to check the allocation (UC-21 E2).
- **E4 The GitLab username of a member is not known.** They are not picked and the admin is told (UC-19 E4).

**Notes**

- "Reviews assigned" is counted, not reviews finished. A fast reviewer is not given more work for being fast, and a slow one is not given less.
- The pick is not random. The same situation always gives the same person, so it can be tested and explained on the MR card: "Ben: 0 reviews today, 3 this week".

**Result:** The MR has one named reviewer and a running response clock.

---

#### UC-06 Work the review queue

- **Actor:** Reviewer
- **Trigger:** A notification, a review window, or a natural break such as an agent running

**Main flow**

1. The reviewer opens the queue. Items are sorted by time left on the response target, least first. Each row shows title, author, size, pipeline state, time left, stack position and Jira priority when available.
2. The reviewer opens the top item and sees the MR card: title, size, pipeline, ticket, review plan, why they were picked, and the timeline so far. Balto holds no description text (constitution article 12). AI findings appear as a count only, for example "4 answered, 0 open". The findings themselves stay in GitLab.
3. The reviewer taps "Review in GitLab". The MR opens in GitLab.
4. The reviewer submits the review in GitLab: approve, request changes, or comments.
5. The reviewer's extension reports the result at once (UC-24 A2). Balto passes the MR to the next holder and stops the reviewer's clock.
6. Balto offers the next item: "Next: !124, about 40 changed lines". The reviewer continues or stops.

**Alternative flows**

- **A1 Review session.** The reviewer taps "Start session". New notifications are held, and items are served one after another until the queue is empty or the reviewer ends the session. A short summary follows.
- **A2 Comments without approval.** This counts as a response. The MR passes to the author.
- **A3 Review started but not submitted.** The MR stays with the reviewer and the author sees "review in progress". This does not count as a response.
- **A4 Empty queue.** Balto shows "Nothing is waiting on you" and the team's "Needs reviewer" list with a "Take it" button. The list holds the MRs without a named reviewer in the member's projects, longest unowned first.
- **A5 Take over.** Any member allocated to the MR's project can take an MR whose reviewer has missed the target, except its author or accountable human, someone who already reviews it, and someone who is on time off or a non-working day. With several reviewers, all of them must have missed it. Balto records the new reviewer with the cause "taken" and tells the previous one. The new reviewer gets a fresh response clock. Nothing is changed in GitLab: the take-over stands in Balto although GitLab still shows the earlier reviewer, until GitLab's reviewer field changes (UC-05 E2). Before the target is missed the take-over is refused with the time left.

**Errors**

- **E1 GitLab cannot be reached from the device** (for example a phone without VPN). Balto says so and offers "Remind me at my desk", which moves the item to the top of the queue on the member's computer.
- **E2 The MR changed since the card was opened** (new push). The card shows "Updated since you opened it".
- **E3 The review was submitted from a browser without the extension, or on a phone.** The queue still shows the MR. The reviewer taps "I reviewed it". Balto asks the extensions for a fresh look (UC-24 A4) and updates as soon as any member's browser confirms it. Meanwhile the MR reads "Checking…", for two minutes at most. Nothing is recorded on the reviewer's word alone.

---

#### UC-07 Acknowledge or hand off

- **Actor:** Reviewer
- **Trigger:** A review notification or a queue item the reviewer cannot handle now

**Main flow (hand off)**

1. The reviewer chooses "Can't review" on the notification or in the queue.
2. Optionally the reviewer gives a reason: no capacity, wrong person, or away.
3. Balto proposes the next eligible reviewer. The reviewer confirms or picks someone else.
4. Balto records the new reviewer and notifies the new reviewer and the author.
5. The new reviewer gets a fresh response clock. The MR's total time in review keeps running.

**Alternative flows**

- **A1 Acknowledge with a commitment.** The reviewer chooses "Within 1 hour", "By end of day" or "Tomorrow morning". Each means a moment in the reviewer's own working hours: an hour of working time from now, the end of today's work, or an hour into the next working day. The author sees the commitment and the next reminder moves to that time. One commitment per round, never longer than one business day. A commitment is a response. While it stands, nobody can take the MR over (UC-06 A5).
- **A2 Snooze to my next review window.** The item is hidden until then. This is private and does not stop the response clock.
- **A3 Wrong person.** The reviewer is excluded from later assignment for this MR: Balto does not name them for it again, and nobody can hand it to them.
- **A4 A sparring partner hands off.** The MR goes to another partner of the ticket, or to the next developer, for this MR only. The review plan is unchanged. To stop being a partner, see UC-22 A6.

**Errors**

- **E1 Nobody else is eligible.** The hand-off is refused with the reason. The reviewer can keep the MR with a commitment, or return it to "Needs reviewer", which notifies the author and admin. Returning is offered only then. Balto does not name the one who returned it for this MR again.
- **E2 Ping-pong.** After two hand-offs on the same MR, Balto stops reassigning: a third is refused. The MR goes to "Needs attention" at the top of the digest and the admin is notified. It is listed there from the second hand-off, for as long as it waits for a review.
- **E3 Commitment missed.** The reviewer gets a reminder and the author gets the reassign offer immediately, without the usual buffer.

---

#### UC-08 See what blocks me and unblock it

- **Actor:** Author
- **Trigger:** The author wants to know why an MR is not merged

**Main flow**

1. The author opens "My MRs". Each MR shows the holder, how long they have held it in working hours, the time left on the target, and one next action.
2. For an MR past its target, the author taps "Nudge". Balto sends one reminder to the holder and shows "Nudged at 10:02". One nudge per wait: a new reviewer, or a new round, can be nudged again.
3. If there is still no response after the buffer, Balto offers "Reassign to Ben, available now". The buffer is the escalation buffer of the working agreement, counted in the holder's working hours: after the target, or after the author's nudge, whichever passes first. While the holder's commitment stands, neither nudge nor reassignment is offered (UC-07 A1).
4. The author confirms. Balto records the new reviewer and tells both reviewers.

**Alternative flows**

- **A1 The target is not yet missed.** "Nudge" is unavailable and shows "Ana has 2 h 10 min left".
- **A2 Urgent.** The author marks the MR urgent with a reason (incident, or it blocks several people), once per MR. The reviewer is notified immediately, even during a review session or outside a review window. Urgent use is counted and visible to the team so it stays rare.
- **A3 The author is the holder.** The next action is the author's: "Resolve 3 threads", "Fix the pipeline", or "Rebase".
- **A4 Approved but not merged.** The next action is "Merge" or "Set auto-merge", linking to GitLab.
- **A5 Stack.** The MRs are shown as one group. The bottom MR is marked as the one blocking the rest.
- **A6 An automatic reminder already went out.** "Nudge" shows when and offers reassignment directly.

**Errors**

- **E1 The holder has reached their daily reminder cap.** The nudge is queued for the start of their next working day. The author is told when it will arrive and is offered reassignment instead.
- **E2 The MR changed in the meantime** (approved or merged a moment ago). Balto shows the new state. Nothing is reassigned.
- **E3 The holder is unreachable** (no working channel). Balto tells the author and offers reassignment at once.

---

#### UC-09 Escalate overdue reviews

- **Actor:** Scheduler
- **Trigger:** Clock thresholds on an MR's timeline

**Main flow**

1. At 50% of the response target, the MR is highlighted in the reviewer's queue. No notification.
2. At the target, Balto sends one reminder to the holder, timed to their working hours.
3. At the target plus the buffer, Balto offers the author a reassignment (UC-08, step 3).
4. Once a day, the team digest lists MRs past their target, oldest first, with holders.
5. On the last working day of the week, each holder gets a list of what will otherwise wait over the weekend.

**Alternative flows**

- **A1 The holder is the author.** The author is reminded after 24 working hours with no activity. The reviewer is not.
- **A2 Recent activity.** If the MR had comments or pushes in the last 2 working hours, the reminder is skipped. It is not sent later; the offer to the author after the buffer still follows.
- **A3 The holder is in a review session.** The reminder is held until the session ends, for at most 2 hours.
- **A4 The holder's time off started after assignment.** No reminder. Balto reassigns immediately and tells the author. The review goes to the person the reviewer rule proposes, or back to "Needs reviewer" when nobody is eligible.
- **A5 Approved MR sits unmerged for 24 working hours.** The author is reminded.

**Errors**

- **E1 Delivery fails on every channel.** The reminder is retried, three times in all and five minutes apart, and then marked undelivered. The author sees "Couldn't reach Ana" with the reassign offer, without waiting for the buffer.
- **E2 The MR was last seen more than 30 minutes ago.** Balto asks the extensions for a fresh look (UC-24 A4). The reminder goes out once one answers and the MR is still waiting. Otherwise it is held and the MR shows its age. An MR entered by hand (UC-26) is read by no browser, so its reminders are not held for this.
- **E3 The MR was merged or closed between scheduling and sending.** The reminder is cancelled and the chat message is struck through.

---

#### UC-10 Hand an MR back after changes

- **Actor:** Author
- **Trigger:** A reviewer requested changes or left comments

**Main flow**

1. The author sees "Changes requested by Ana, 3 open threads" as the next action.
2. The author, or their agent, makes the changes and pushes.
3. The author taps "Hand back" in Balto or re-requests review in GitLab.
4. The MR returns to the same reviewer. A new round and a new response clock start.

**Alternative flows**

- **A1 The author pushes but does not hand back.** After 15 minutes with all threads answered, Balto asks "Hand back to Ana?". It does not hand back by itself, because a push may be partial work.
- **A2 Approved with comments.** The MR is ready to merge. Optional comments do not start a new round.
- **A3 The original reviewer is now Away.** Balto proposes another reviewer and notes that this is round 2, with a link to the earlier discussion. Another reviewer can be named only then: otherwise the MR goes back to the reviewer who knows it.

**Errors**

- **E1 The push reset existing approvals** (a project setting). Balto returns the MR to the approvers and tells the author why it is blocked again.
- **E2 The author re-requested review in GitLab from a browser without the extension.** Balto learns it at the next observation. "Hand back" in Balto works at once.

---

#### UC-11 Land an approved MR

- **Actor:** Author
- **Trigger:** All required approvals are given

**Main flow**

1. Balto tells the author "Ready to merge".
2. The author merges in GitLab, sets auto-merge, or adds the MR to the merge train.
3. GitLab merges. The extension reports it. Balto closes the timeline, strikes through the chat message and tells the author.

**Alternative flows**

- **A1 Auto-merge was already set.** No "ready" notification. The author hears only when it merged or when something blocks it.
- **A2 Stack.** GitLab retargets the next MR. Balto marks it as the new bottom and moves it up in its reviewer's queue.
- **A3 Low lane (Phase 3).** After the merge, Balto starts verification (UC-17).

**Errors**

- **E1 The pipeline fails after approval or on the merge train.** The MR passes to the author with the failed job named.
- **E2 Merge conflict.** The MR passes to the author with "Rebase needed".
- **E3 Another gate blocks the merge** (unresolved threads, a missing code owner approval). Balto names the gate and its holder.
- **E4 The merge happened where no extension saw it** (auto-merge or a merge train at night). Balto learns it at the next observation and uses GitLab's merge time.

---

#### UC-12 Set working days, time off and availability

- **Actor:** Any member. The team admin for team holidays.
- **Trigger:** Planned leave, a sick day, part-time work for this team, a heavy week, or a preference for fixed review times

**Main flow**

1. The member opens the calendar. It shows their working days and hours for this team, their time off, and the team's holidays.
2. The member sets the days they work for this team, for example Monday to Thursday, and the hours on those days.
3. The member adds time off: one day, a range of days, or part of a day. A reason is optional and visible only to the member.
4. Balto shows what the entry affects: the reviews the member would hold on those days and the tickets they are sparring partner on.
5. From then on, for those days:
   - assignment skips the member, and also skips them when their time off starts before they could use the response target
   - their clocks pause
   - their notifications are held until they are back
6. The team calendar shows who is off on which day, per project, as dates only. It marks the days on which a project has fewer than two people who can review.

**Alternative flows**

- **A1 Time off starts while the member holds reviews.** On their last working day before it, Balto lists them and offers "Hand off all" as the default, or to keep selected ones. Anything still held when the time off starts is reassigned (UC-09 A4).
- **A2 Away now.** One tap on the phone: "Away until" a date. It creates time off starting now, for a sick day.
- **A3 At capacity.** A status, not a calendar entry: the member is working but takes no new reviews as next developer. MRs of tickets they are sparring partner on still arrive.
- **A4 Review windows.** The member sets fixed review times, for example 09:30, 13:30 and 16:30. Non-urgent notifications are delivered at the next window.
- **A5 Team holidays.** The admin adds public holidays and company days off. Clocks pause for everyone and nobody is assigned.
- **A6 Entered afterwards.** A member may add time off for up to two past working days, for a sick day entered on return. The clocks for those days are recomputed. Reminders already sent are not withdrawn.
- **A7 A ticket's only sparring partner is off for more than three working days.** Balto asks the lead to name a stand-in for that period (UC-22 A4).
- **A8 Time off changed or cancelled.** The member can be assigned again from that moment.

**Errors**

- **E1 The entry leaves nobody eligible to review in a project.** It is allowed. The admin is warned, the team calendar marks the days, and new MRs will land in "Needs reviewer".
- **E2 Overlapping entries.** They are merged into one.
- **E3 At capacity for more than 5 working days.** Balto asks the member to confirm it, so a forgotten status does not quietly shrink the reviewer pool.
- **E4 The end is before the start.** Rejected.
- **E5 Time off ends.** The member can be assigned again from their first working hour. Held notifications arrive as one summary, not one by one.

The calendar is Balto's own. Reading time off from an HR system or a shared calendar is not planned for the first version.

---

#### UC-13 Review team health

- **Actor:** Any member, usually in a retro
- **Trigger:** The team wants to know whether the agreement holds

**Main flow**

1. The member opens Insights and sees, per week:
   - first-response time and time in review at the 75th and 90th percentile, in working hours
   - share of MRs that waited more than 24 working hours
   - share of reviews that met the response target
   - where the time went: reviewer, author, pipeline, nobody
2. The member opens the slowest MRs of the period and reads their timelines.
3. The team adjusts the working agreement if needed (UC-03).

**Alternative flows**

- **A1 Personal view.** Private to each member: my response times, my review load, how long my MRs waited.
- **A2 Agent-authored against human-authored.** The same metrics split by the tag from UC-04, because the gap is large enough to hide in a blended number.
- **A3 Review load.** Open reviews, reviews assigned today and this week, and tickets as sparring partner, per person right now, shown so the team can see overload. It is not a ranking and shows no speed.
- **A4 Health checks against rushed approvals.** Approvals with no comments on larger MRs, approvals within a minute of opening, reverts after merge, and MRs merged despite an open or dismissed critical AI finding.
- **A5 Before and after.** For each version of the working agreement, the same numbers for the weeks before and after it took effect. Neither Google nor Meta has re-tested these practices on agent-written code, so this is how the team finds out whether they work here.
- **A6 Agent volume checks.** Size of agent-written MRs over time, and agent-written MRs that were closed without merging after waiting for review.
- **A7 By review mode.** The team numbers split by how the reviewer was chosen: sparring partner, pool, anyone, or stand-in. First-response time, time in review, rounds per MR, and the health checks. This is how the team tests its own finding that sparring suits bigger tasks.
- **A8 By project.** Every number can be filtered to one project.

**Errors**

- **E1 Too little data** (fewer than 20 MRs in the period). Balto shows counts and the individual MRs instead of percentiles.
- **E2 Timeline gaps from a sync outage.** Affected MRs are left out of the percentiles and counted as "incomplete".
- **E3 History load still partial.** The affected weeks are marked.

---

#### UC-14 Use Jira context

- **Actor:** Any member; the browser extension reads
- **Trigger:** An MR references a Jira ticket key in its title, branch or description
- **Precondition:** None for the key and link. For ticket details, the admin has set the Jira address (UC-01).

**Main flow**

1. When the extension reads an MR, it picks out the Jira key and the link to the ticket and sends them with the observation (UC-24).
2. The MR card and the queue row show the key as a link. The key ties the MR to its ticket and review plan (UC-22).
3. When a member opens the ticket in Jira, the extension reads its summary, type, priority, status and epic, and sends them.
4. From then on the card shows those details. Among items with similar time left, higher Jira priority sorts first.
5. Insights can group waiting time by ticket and by epic.

**Alternative flows**

- **A1 Several keys.** The first is the primary ticket. The others are listed.
- **A2 No key.** The card shows "No Jira ticket". The team can turn on a gentle prompt to add one.
- **A3 Nobody has opened the ticket yet.** The card shows the key and link only.

**Errors**

- **E1 The text looks like a key but is not a ticket** (for example `UTF-8`). Balto keeps only keys whose project prefix the team has listed, or that GitLab itself rendered as a Jira link.
- **E2 The Jira page cannot be read** (not signed in, or Jira's page changed). Nothing is sent. The key and link from GitLab remain.
- **E3 Ticket details are old.** They show their age and are refreshed the next time any member opens the ticket.

Balto writes nothing to Jira. It sets no flag and adds no comment, because it has no connection to Jira.

---

#### UC-15 Route by risk lane (Phase 3)

- **Actor:** Team admin defines the rules; Scheduler applies them
- **Trigger:** An MR's automated checks are answered (UC-16), or a push changes its files

**Main flow**

1. In the working agreement, the admin defines the sensitive paths, a narrow set of low-risk paths, the work types (MR labels for repeatable kinds of agent work), and which work types the team has promoted to the Low lane.
2. When the checks are answered, Balto runs the MR through the gates below, in order.

   | Gate | The MR passes when | If it fails |
   |---|---|---|
   | 1 Sensitive | It touches no sensitive path, deletes no tests, changes no assertions or CI configuration, and no critical AI finding was dismissed. | Sensitive lane |
   | 2 Eligible | It touches only low-risk paths, or carries the label of a promoted work type. | Standard lane |
   | 3 Size | It is under the team's size limit for the Low lane. | Standard lane |
   | 4 Checks | The pipeline is green and the AI review is present with no open finding. | Standard lane |
   | 5 Track record | Its work type is currently trusted and under its daily cap. MRs that qualify by path skip this gate. | Standard lane |

3. The MR card shows the lane, the gate that decided it, and the approvals it still needs.
4. **Standard:** one reviewer is assigned (UC-05). **Sensitive:** two.
5. **Low:** no reviewer is assigned. The accountable human merges, and Balto starts verification (UC-17).

**Alternative flows**

- **A1 A later push fails a gate.** The lane is raised, a reviewer is assigned and the author is told which gate decided.
- **A2 The author wants a human review anyway.** Requesting a reviewer puts the MR in the Standard lane.
- **A3 Earning the Low lane.** When a work type meets the track-record rule in the [workflow](workflow.md), Balto proposes it to the team. The team decides by changing the working agreement.
- **A4 Losing the Low lane.** A revert, a hotfix or a failed verification of an MR of that work type suspends its Low lane at once. Its open MRs return to the Standard lane. The team decides when to restore it.
- **A5 Daily cap reached.** Further MRs of that work type that day go to the Standard lane.
- **A6 An AI classifier is connected.** It may raise a lane. It can never lower one.

**Errors**

- **E1 The file list cannot be read or is too large.** Sensitive lane.
- **E2 No rule matches.** Standard lane.
- **E3 The AI review is missing** (UC-16 E1). The MR cannot use the Low lane.
- **E4 A work-type label on an MR that the work type's agent account did not open.** The label is ignored, the MR is Standard, and the admin is told.
- **E5 GitLab's approval rules still require an approval.** Balto assigns a reviewer and shows "GitLab requires an approval". GitLab decides, not Balto.

**Constraints**

- Balto only decides whether to assign a reviewer. GitLab's approval rules must mirror the lanes, because GitLab is what actually enforces approvals.
- The team should ask its auditor before using the Low lane. Whether a merge by the accountable human after AI review satisfies a given audit is unsettled.
- The evidence for landing changes without a person is observational and comes mainly from one company (Meta). That is why the Low lane comes last, is earned, and is verified.

---

#### UC-16 Answer the automated checks first (Phase 2)

- **Actor:** Author
- **Trigger:** An MR is marked ready
- **Precondition:** An AI reviewer posts its findings on MRs in GitLab as comment threads, and the admin has told Balto which GitLab account it uses

**Main flow**

1. The pipeline and the AI reviewer run in GitLab. The holder is the pipeline.
2. The extension reads the results on the MR page and reports them: the pipeline status, how many AI findings are open, and whether the MR description has the evidence block.
3. If anything is open, the MR passes to the author with one next action, for example "Answer 3 AI findings" or "Add the evidence block". No person is asked to review yet.
4. The author fixes each finding with a push, or dismisses it with a reason by resolving its thread in GitLab.
5. When the pipeline is green, no AI finding is open and the evidence block is present, Balto works out the lane (UC-15) and assigns a reviewer (UC-05). The review clock starts now.

**Alternative flows**

- **A1 Clean the first time.** The flow goes straight to step 5.
- **A2 No AI reviewer is configured.** The checks are the pipeline and the evidence block only.
- **A3 Urgent.** The author skips the wait. Balto assigns a reviewer at once and the reviewer's card shows "automated checks skipped". Skips are counted like urgent marks.
- **A4 The author dismisses a finding the AI reviewer marked critical.** This is allowed. The reviewer's card shows "1 critical AI finding dismissed", and from Phase 3 the MR moves to the Sensitive lane.
- **A5 New findings after a later push, while a person is reviewing.** They become the author's next action. The reviewer is not notified and keeps the MR.

**Errors**

- **E1 The AI reviewer has not finished after 15 minutes.** Balto stops waiting, assigns a reviewer, and marks the MR "AI review missing".
- **E2 Balto cannot tell the AI reviewer's comments from a person's** (the account is not configured or has changed). The flow continues as in A2 and the admin is alerted.
- **E3 The AI reviewer repeats a finding the author already dismissed.** It is counted once. The MR does not return to the author for it.
- **E4 The author leaves findings unanswered for 24 working hours.** The author is reminded (UC-09 A1).

**Result:** A person is asked to review only after the machine feedback has been dealt with, and never sees it as extra reading.

---

#### UC-17 Verify a change after merge (Phase 3)

- **Actor:** Reviewer, acting as verifier
- **Trigger:** A Low-lane MR is merged

**Main flow**

1. Balto names a verifier by the same rules as UC-05, never the accountable human, and tells them once.
2. The MR appears in the verifier's queue under "To verify". The verifier opens it in GitLab.
3. The verifier marks it "Verified" in Balto.
4. Balto records who verified it and when, and adds the result to the work type's track record.

**Alternative flows**

- **A1 Concern.** The verifier marks "Concern" with a note. The author's next action becomes "Fix or revert", and the work type's Low lane is suspended (UC-15 A4).
- **A2 Sampling.** For a work type with a long clean record, the team may verify a share of its MRs, for example one in five. The others are recorded as "not sampled". The default is every MR.
- **A3 Waived.** For deterministic work types such as formatting, the team may waive verification. These MRs are listed in Insights as merged without human review.
- **A4 Hand off.** As in UC-07.

**Errors**

- **E1 The verification target is missed** (proposed default 8 working hours). The verifier is reminded, then the verification is reassigned. While three or more verifications of a work type are overdue, its Low lane is paused.
- **E2 The MR is reverted before it is verified.** The verification closes as "reverted" and counts against the track record.
- **E3 Nobody is eligible to verify.** The MR is listed under "Needs reviewer" and the work type's Low lane is paused.

**Result:** Every change that merged without a reviewer still has a named person who looked at it, or a recorded decision that nobody needs to.

---

#### UC-18 Create a team

- **Actor:** A developer who becomes the team's first admin
- **Trigger:** A team wants to start using Balto
- **Precondition:** The person can open Balto's address. No account is needed.

**Main flow**

1. The person opens Balto. The start page lists the teams this device already holds (UC-27) and offers "Create a team".
2. The person chooses "Create a team" and types the team's name, their own first name and last name, and may choose a picture.
3. Balto creates the team, makes the person its admin, and answers with a member token and the team's join link. The device keeps both in its device list.
4. Balto shows the join link with "Copy link", so the admin can paste it in the team's chat at once (UC-19).
5. The admin continues with the base addresses of GitLab and Jira (UC-01).

**Alternative flows**

- **A1 Several teams.** A person can create or join several teams from one device. Each is its own entry in the device list, with its own member and member token. Being in two teams makes a person two members, one in each.
- **A2 A picture later.** As in UC-02 A7.
- **A3 Only the first team.** An installation started with `--allow-create=false` lets anyone create the first team and refuses any further one (E3). An operator uses it when one Balto serves one team.

**Errors**

- **E1 A name is empty or longer than 100 characters**, the team's or the person's, after spaces at either end are removed. Refused, naming the field.
- **E2 The picture is refused.** As in UC-02 E3. The team can be created without a picture.
- **E3 This installation does not allow more teams.** It was started with `--allow-create=false` and already has a team. Refused: "This Balto does not allow new teams. Ask its operator." Nothing is created.
- **E4 Too many tries from one network address.** As in UC-02 E9.
- **E5 The person abandons the flow before step 3.** Nothing is created and nothing is kept.

**Result:** A team exists with one admin, and that admin's device holds the join link to share.

---

#### UC-19 Share and rotate the join link

- **Actor:** Any member, who shares the link. Team admin, who rotates it.
- **Trigger:** The team needs its developers in Balto, or the link may have reached someone outside the team

**Main flow**

1. A member opens Settings, "Team link", on a device that holds the link, and chooses "Copy link". On a phone, "Share" opens the phone's share sheet.
2. The member pastes the link in the team's chat.
3. Each developer who opens it joins the team (UC-02), and is allocated to all of the team's projects.

**Alternative flows**

- **A1 The device has no link.** A device that was opened with a device link (UC-27 A1) holds no join link, because a device link carries no join secret. Settings says "This device has no team link. Copy it on another device, or ask a teammate." An admin can make a new one (A2).
- **A2 The admin rotates the link.** In Settings, an admin chooses "Make a new link" and confirms. Balto makes a new secret at once. The old link stops working: opening it answers as UC-02 E1. Members already in the team are not affected; their member tokens keep working. The admin's device keeps the new link, ready to copy.
- **A3 A device's saved link is old.** The team carries the time its link was last made (`joinLinkChangedAt`). When that is later than the time the device saved its link, Settings says "The team link was changed. Ask a teammate for the new one." and offers no copy of the old one.

**Errors**

- **E1 A member who is not an admin tries to rotate the link.** Refused. Settings shows rotation to admins only.
- **E2 The link reached someone outside the team.** Whoever has the link can join, and nothing stops them but the link. The admin rotates it (A2), removes anyone who should not be in the team (UC-20 A5), and shares the new link.
- **E3 The link is opened many times from one network address.** Slowed down as in UC-02 E9.
- **E4 A new member has not connected the extension.** They can type their GitLab username in their profile instead. Until Balto knows it, they are listed as "GitLab user unknown" and get no reviews. The admin can also enter it.

**Result:** Every member can bring a teammate in with one link, and an admin can make an old link useless at any time without disturbing anyone already in the team.

---

#### UC-20 See and manage team members

- **Actor:** Any member, to look. Team admin, to manage.
- **Trigger:** Someone wants to know who is on the team, who is around, or who to ask

**Main flow**

1. The member opens Members. The list shows every developer in the team with:
   - first name and last name, their picture or initials, and whether they are an admin
   - the projects they are allocated to
   - today: working, off, or back on a date
   - their next planned time off
   - open reviews, reviews assigned today, and tickets they are sparring partner on
   - whether their browser extension is connected, and when it last reported
2. The member filters the list by project, or opens one person to see their working days and time off as dates.
3. The admin sees the same list with markers for members with a problem: GitLab user unknown, no extension connected, unreachable, or allocated to no project.

**Alternative flows**

- **A1 Change one's own name or picture.** Every member changes their own first name, last name and picture in Settings. The name stays unique in the team (UC-02 E2).
- **A2 Change a member's projects** (UC-21).
- **A3 Make a member an admin, or take the role away.**
- **A4 Set a member's GitLab username.** The member, or an admin, types it when no extension has reported it (UC-19 E4).
- **A5 Remove a member.** An admin removes a member from Members, after a confirmation. Every member token and API token of theirs stops working at once, so each of their devices returns to the start page (UC-02 E6). The reviews they hold are reassigned, their open MRs go to "Needs owner", and they are taken out of every review plan, whose leads are told (UC-22 E3). Their history stays in the timelines, under their name.
- **A6 A member leaves by themselves.** In Settings, "Leave this team", after a confirmation. Same effect as A5. The device removes the team from its list.

**Errors**

- **E1 Removing or demoting the last admin, or the last admin leaving.** Removing or demoting the last admin is refused. The last admin cannot leave while other members are in the team. Balto answers `last_admin`: "Name another admin first."
- **E2 Removing someone leaves a project with nobody who can review.** Allowed after a warning that names the project.
- **E3 An admin tries to remove themselves.** Refused from Members; they leave instead (A6).

**What the list never shows:** anyone's response times or other speed numbers (constitution article 5), and the reason for anyone's time off.

---

#### UC-21 Manage projects

- **Actor:** Team admin. Every member uses the project filter.
- **Trigger:** The team works in more than one GitLab project, or starts a new one

**Main flow**

1. A member opens the MR overview of a project in GitLab. For a project Balto does not know, the extension asks "Track this project in Balto?". On yes, Balto creates the project with its open MRs (UC-24) and tells the admin.
2. The admin allocates members to the project. Only allocated members can be sparring partner, pool member or next developer there.
3. Members see a project filter on Home, the queue, Members, the calendar and Insights. The default is all their projects.
4. Each MR shows its project. The rotation of the next developer runs per project.

**Alternative flows**

- **A1 Per-project settings.** A project can override the response target (UC-03 A2).
- **A2 Archive a project.** Balto stops accepting observations for it. Its history stays in Insights.
- **A5 Added in Balto.** The admin pastes the project's GitLab address into Projects. It fills with MRs when a member next opens it in GitLab.
- **A6 Admins only.** The team can decide that only an admin may add a project.
- **A3 A member allocated to several projects.** Their limit of open reviews counts across all of them.
- **A4 New members.** They are allocated to all of the team's projects when they join (UC-02 step 4). The admin changes that afterwards (step 2).

**Errors**

- **E1 The project is already tracked by another team.** Refused, with that team's admin to contact.
- **E2 An allocated member cannot approve in the GitLab project.** They say so with a "wrong person" hand-off. The member is flagged in the project's list and not picked there until the admin confirms or removes the allocation.
- **E3 A project has fewer than two allocated members.** Allowed with a warning: an MR by one of them may have nobody to review it.
- **E4 The project was deleted or moved in GitLab.** The extension reports that it is gone. Balto marks it "not found", stops reminders for its MRs and tells the admin.

---

#### UC-22 Choose who reviews a ticket: sparring partners, a pool, or anyone

- **Actor:** Author, as the lead: the developer who registers the Jira ticket and opens its MRs. Reviewer, as sparring partner or pool member.
- **Trigger:** The lead starts a ticket, or opens the first MR of a ticket that has no review plan
- **Why:** The team found that a sparring partner who follows a bigger task reviews it faster and better than whoever is next, and that the next developer works well for bug fixes and small changes. The lead knows which kind of ticket this is.

**Main flow**

1. The lead opens "Review plans", chooses "New", and enters the project and the Jira key of the ticket. Or the lead answers Balto's question on the first MR of the ticket, in the app or in Balto's panel on the GitLab page: "Who reviews PAY-123?".
2. The lead chooses one of three modes.

   | Mode | Who reviews each MR of the ticket | Suits |
   |---|---|---|
   | **Sparring** | The sparring partner the lead names. The lead can name several: then one of them reviews each MR, or all of them if the lead asks for that. | Bigger tasks with several MRs, where context matters |
   | **Pool** | One person out of a set the lead names. Balto picks the next developer among them for each MR. | Work that only some people can judge: a component, a technology |
   | **Anyone** | The next developer among everyone allocated to the project: free, and with the fewest reviews today and lately. | Bug fixes and small changes. This is the default. |

3. For Sparring, Balto proposes partners: members of the project who are partner on the fewest tickets and are not off during the next five working days. The lead confirms or picks others. For Pool, the lead ticks at least two people.
4. Each sparring partner gets one notification with the ticket and the lead's name, and accepts or declines. Pool members are not asked. They hear from Balto only when they are picked for an MR.
5. From then on, every MR of the ticket is assigned by the plan (UC-05), with the same clock, reminders and hand-off as any review. An MR belongs to the ticket when it carries the Jira key in its title, branch or description, when it is stacked on an MR of the ticket, or when the lead attaches it on the MR card.
6. The lead ends the plan when the ticket's work has merged. The plan and its MRs stay visible as history.

**Alternative flows**

- **A1 No plan.** The lead does nothing. Every MR of the ticket goes to the next developer, or to the lead's general sparring partner when they have one (A11). This is the normal path for a bug fix.
- **A2 A partner declines, or does not answer within the response target.** Balto proposes the next candidate to the lead. Until one partner has accepted, MRs are assigned as in Anyone.
- **A3 A plan for one MR only.** On the MR card the lead picks a mode and people for that MR. It overrides the ticket's plan for that MR.
- **A4 A partner is off.** With several partners, the others cover. With one partner, single MRs go to a stand-in (UC-05 A7), and for more than three working days Balto asks the lead to name a stand-in partner for the period.
- **A5 Work without a Jira key.** The plan gets a title instead. Balto asks the lead on each new MR in that project: "Part of Payment refactor?".
- **A6 Change the plan.** The lead can change the mode or the people at any time. A partner can step down. The change applies to MRs not yet under review. Newly named partners see the ticket's earlier MRs.
- **A7 Balto suggests ending.** When the Jira issue is done, or no MR of the ticket has been open for ten working days, Balto asks the lead whether to end the plan.
- **A8 Balto suggests sparring.** On a larger MR, or the third open MR of a ticket under Anyone, Balto asks the lead once whether to name a sparring partner (UC-05 A9).
- **A9 Every partner reviews.** The lead asks that all partners review each MR, or one particular MR. Each partner then holds the MR with their own clock, and it is ready when all have approved.
- **A10 Sensitive lane (Phase 3).** Whatever the mode, a second, independent approval comes from the next developer of the project (UC-05 A6).
- **A11 General sparring partner.** In their settings a member names one general sparring partner, who accepts once. From then on, every ticket that member leads and that has no review plan is reviewed by that partner. The member can narrow this to tickets where they choose Sparring, so that bug fixes still go to the next developer. A review plan made for a ticket always wins. When the general partner is off, the next developer stands in.
- **A12 Chosen on the GitLab page.** The lead picks the mode and the people in Balto's panel on the MR page, without opening Balto (UC-25).
- **A13 Created by another application.** A script or agent creates the plan through the API with the lead's token (UC-23 A2).

**Errors**

- **E1 A chosen partner is already sparring partner on the limit of tickets** (proposed 2). Balto does not propose them. The lead may still ask, and the partner decides.
- **E2 The ticket already has a review plan.** Balto opens it for editing. If another member is its lead, only that lead or an admin can change it.
- **E3 A partner or pool member is removed from the team or the project.** They are taken out of the plan and the lead is told. With no partner left, or fewer than two people in the pool, MRs are assigned as in Anyone until the lead repairs the plan.
- **E4 The lead names themselves or the accountable human.** Refused.
- **E5 Nobody else is allocated to the project.** No plan can be made. Balto names the project problem (UC-21 E3).
- **E6 The lead is removed from the team.** The plan ends. Its open MRs go to "Needs owner".
- **E7 Nobody in the pool is free when an MR arrives.** The MR goes to a stand-in and the lead is told (UC-05 A11).

**Rules**

- An MR has one named reviewer at a time, unless the lead asked for every partner. A pool is never notified as a group (constitution articles 1 and 3).
- A review plan changes only who reviews. The response target, the reminders and the health checks stay the same.
- A sparring partner or pool member is never the lead or the accountable human of the ticket's MRs.
- Balto does not decide which mode suits a ticket. The lead does. Balto only asks and suggests.

**Result:** Every ticket has an answer to "who reviews this?" before its first MR is ready, and a bigger task has reviewers who know it from the first MR to the last.

---

#### UC-23 Create and manage API tokens

- **Actor:** Any member
- **Trigger:** The member wants to connect the browser extension or another application

**Main flow**

1. The member opens Settings, "API tokens", and chooses "Create token".
2. The member gives it a name, for example "Chrome on my laptop", chooses what it may do, and when it expires (default 90 days, one year at most).

   | Right | Allows |
   |---|---|
   | **Sync** | Send MR observations, add projects, create and change review plans |
   | **Read** | Read my queue, my MRs and the state of the team's MRs |

3. Balto shows the token once. In the extension's popup the member types Balto's address, for example `https://balto.company.com`, and pastes the token. Chrome asks to allow the extension on that address, and the member allows it.
4. The extension calls the API with it. Balto answers with the member's name, their team and the team's GitLab address, and the extension shows "Connected as Teo".
5. Settings lists the member's tokens: name, rights, created, expires, last used. The member can revoke any of them.

**Alternative flows**

- **A1 Connect in one step.** The member chooses "Connect to Balto" in the extension. Balto opens, the member confirms, and Balto hands a new token to the extension. Nothing is copied by hand.
- **A2 Another application.** Any program can use a token the same way, for example a script that creates the review plan when an agent opens an MR. The API is described in an OpenAPI document. Everything sent with a token is recorded as done by that member.
- **A3 Renewal.** Seven days before a token expires, the member is told in the app and in the extension.
- **A4 Admin overview.** An admin sees which tokens exist in the team, never their values, and can revoke any.
- **A6 Getting the extension.** On the start page, and in the app under Settings, API tokens and in Home's empty state, "Download the Balto extension for Chrome" downloads `balto-extension.zip` from Balto's own address, with its version. The page lists the steps: unzip, open `chrome://extensions`, switch on Developer mode, "Load unpacked", choose the folder, then connect with a token. Chrome installs with one click only from its Web Store; until the team decides how the extension is distributed ([plan, decision 17](plan.md#7-assumptions-and-open-decisions)), this is how a member gets it.

**Errors**

- **E1 The token is expired or revoked.** The API refuses the request. The extension shows "Reconnect" and stops sending. After reconnecting it sends a fresh snapshot, so nothing is lost.
- **E2 The token is wrong.** Refused with the same message as an unknown token.
- **E3 Too many requests.** The API slows that token down and says when to try again.
- **E4 The member was removed from the team.** All their tokens stop working.
- **E5 A token may have leaked.** The member or an admin revokes it. The admin can also exclude everything it sent after a given moment. The affected timelines are then rebuilt without those observations.
- **E6 More than ten active tokens.** Refused until one is revoked.
- **E7 Balto's address is wrong.** The address is malformed, does not answer, or does not answer as Balto. The extension says so and saves nothing. An address with `http://` is accepted only after a warning that the token would travel unprotected, as in UC-01 E4.

**Rules**

- A token is shown once and stored only as a hash. It starts with `balto_`, so that secret scanners recognise it.
- The extension holds no built-in Balto address. The member sets it, and the extension asks Chrome for access to it at run time, as it does for GitLab and Jira (UC-01). One extension talks to one Balto address with one token at a time.
- A token can never do more than its member can. It cannot create tokens, change team settings, or read another person's private numbers. One exception: an admin's token may set the team's GitLab and Jira base addresses, so that "Take from current page" works from the extension (UC-01).

---

#### UC-24 Keep MRs up to date from the browser

- **Actor:** Browser extension, for the member whose token it holds
- **Trigger:** The member opens a GitLab page of the team
- **Precondition:** The extension knows Balto's address and is connected with a token (UC-23). The page is on the team's GitLab base address, and the member has allowed the extension there (UC-01).

**Main flow: the MR overview of a project**

1. The member opens a project's MR overview in GitLab. The extension recognises the address.
2. The extension reads every open MR of the project, not only the ones on the visible page: title, link, author, draft or ready, reviewers, approvals, pipeline, labels, Jira key, last update.
3. It sends them to the API as one snapshot marked complete.
4. Balto creates the MRs it did not know and updates the others (UC-04). For MRs it holds as open that are missing from the snapshot, it asks the extension to look at each one: merged or closed.
5. The extension's icon shows "Synced 12 MRs, just now".

**Alternative flows**

- **A1 An MR page is opened.** The extension reads that MR in full: draft or ready, reviewers and their review state, approvals, pipeline, conflicts, Jira key and link, the number of AI findings, whether the evidence block is present, and the time of each step from the MR's activity. It sends one observation. This is how Balto follows an MR from draft to ready, approved and merged.
- **A2 A click changes the MR.** The extension listens for "Mark as ready", "Mark as draft", approve, submit review, re-request review and merge. After the click it waits until GitLab shows the change, reads the MR again and sends the observation at once.
- **A3 The page stays open.** The extension reads again every five minutes and when the tab becomes visible.
- **A4 Balto asks for a fresh look.** Before a reminder, Balto lists the MRs it needs seen again. Every connected extension asks for this list about once a minute. The first one whose user can see the MR reads it in the background and reports.
- **A5 Background refresh.** While Chrome is running, the extension re-reads the open MRs of the tracked projects every ten minutes, even with no GitLab tab open. A member can switch this off.
- **A6 A project Balto does not know.** The extension asks whether to track it (UC-21). Until then it sends nothing about it.
- **A7 A Jira ticket page is opened.** The extension reads the ticket's details (UC-14).
- **A8 Nothing changed.** The extension sends only a short "still the same": the MR and a fingerprint of what it last sent. It updates "last seen". When Balto does not hold that observation, it asks for it in full and the extension sends it at once.

**Errors**

- **E1 The member is not signed in to GitLab.** The extension cannot read. It says so on its icon and sends nothing.
- **E2 GitLab's pages changed and the extension cannot find what it needs.** It sends nothing for the part it cannot read, and reports "reader out of date" with the GitLab version. The admin is alerted. The extension never guesses.
- **E3 Balto cannot be reached** at the address the member set. The extension keeps the latest observation of each MR for up to 24 hours and sends it when Balto is back.
- **E4 The token is expired or revoked.** See UC-23 E1.
- **E5 The page is on another address, or in a project the team does not track.** The extension reads nothing and sends nothing.
- **E6 A project has several hundred open MRs.** They are read in portions. The snapshot is marked complete only when all were read.
- **E7 The member cannot see an MR.** Balto does not learn about it from this member.
- **E8 Two extensions report the same change.** The second is recognised as a duplicate (UC-04 E2).

**What the extension never sends:** diffs, file contents, the text of comments, the text of the description, or anything from a page outside the team's tracked projects. From the description it sends only the Jira keys it found and whether the evidence block is present.

**Result:** Balto's picture of every open MR is as fresh as the last time any member's browser saw it, and each MR shows that time.

---

#### UC-25 Choose the reviewer and start the review from the GitLab page

- **Actor:** Author, as the lead of the ticket
- **Trigger:** The author is on their MR's page in GitLab
- **Precondition:** The extension is connected (UC-23) and the project is tracked

**Main flow**

1. On the MR page the extension shows a small Balto panel: who holds the MR, the named reviewer, the time left, and the ticket's review plan.
2. For a ticket without a review plan, the panel asks "Who reviews PAY-123?": Sparring with a person, prefilled with the author's general sparring partner, Pool with several people, or Anyone.
3. The author chooses. The extension sends the review plan to the API with the people chosen, the link to the MR, and the Jira key and link (UC-22).
4. The author clicks GitLab's "Mark as ready". The extension notices the click, waits until GitLab shows the MR as ready, and reports it (UC-24 A2).
5. Balto runs the automated-checks step (UC-16) and names the reviewer (UC-05). Because the author has just chosen, Balto does not wait the usual five minutes.
6. The reviewer is notified. The panel shows "Ana is reviewing, 4 h left".
7. If GitLab's reviewer field does not show Ana, the panel offers "Set Ana as reviewer in GitLab". On a click, the extension sets it in the page, as the author.

**Alternative flows**

- **A1 The ticket already has a plan.** The panel shows it. The author can change it for this MR (UC-22 A3).
- **A2 The MR was opened as ready.** Step 4 is skipped. The first observation starts the flow.
- **A3 Back to draft.** The extension reports the click. The clocks stop.
- **A4 The reviewer opens the page.** The panel shows "Waiting on you, 2 h left" with the actions Commit to a time and Can't review (UC-07).
- **A5 Anyone else opens the page.** The panel shows who holds the MR and since when. Nothing can be changed.
- **A6 Without the extension.** The same choice can be made in the Balto app (UC-22), or by another application through the API (UC-23 A2).

**Errors**

- **E1 The click did not take effect in GitLab.** The extension reads that the MR is still a draft. Nothing is reported as ready.
- **E2 The extension is not connected.** The panel shows "Connect to Balto" (UC-23).
- **E3 A chosen person is not a member, or not allocated to the project.** Refused with the reason.
- **E4 The MR carries no Jira key.** The plan is made for this MR only, or under a title (UC-22 A5).
- **E5 Setting the reviewer in GitLab fails.** The panel says so. Balto's named reviewer stays, and they were already notified.
- **E6 The person on the page is not the author or the lead.** They can see the plan but not change it.

**Result:** The author chooses the reviewer and starts the review where they already are, in GitLab, and the reviewer is notified within seconds of "Mark as ready".

#### UC-26 Add an MR and record its steps by hand, without the extension

- **Actor:** Any member
- **Trigger:** A member wants Balto to follow an MR that no extension has reported: they work without the extension, on a phone, or the MR is in a project nobody has opened yet
- **Precondition:** The team's GitLab address is set (UC-01) and the MR's project is tracked (UC-21)
- **Why:** Balto must be usable by a team, or a member, that does not run the extension. Decided on 22 November 2026.

**Main flow**

1. The member chooses "Add an MR" and pastes the MR's GitLab address. Optionally they enter its title, the Jira key of its ticket, its author (a member, the member themselves by default) and whether it is still a draft.
2. Balto checks that the address is an MR under the team's GitLab address, in a tracked project, and takes the project and the MR number from it.
3. Balto stores what the member entered as an observation reported by that member and marked "entered by hand", unchanged and attributed like any other (constitution article 11). The MR appears as any MR does (UC-04), with "Entered by hand by Teo" and last seen at the moment of entry.
4. As the MR moves in GitLab, any member records its steps on the MR card: Ready, Back to draft, Review requested from one or more members, Changes requested, Approved, Changes pushed, Merged, Closed, Reopened. Each step is a new observation by that member, at the moment it was recorded.
5. The holder, the timeline and the working-hours clocks follow from these observations by the same rules as for an extension's (UC-04). Each recorded step counts as a fresh look: "last seen" moves, and reminders may go out on it.

**Alternative flows**

- **A1 Only the link.** Without a title, the MR is shown as "api !12" until a member adds the title on the card or an extension reads it.
- **A2 The Jira key.** Entered with the MR, or later on the card with "Set the Jira key". It is shown as a link to the ticket (UC-14) and ties the MR to its ticket (UC-22).
- **A3 An extension reads the MR.** Adding the MR asks the connected extensions for a fresh look (UC-24 A4). Once any extension has read the MR, its readings take precedence: the steps entered by hand stay stored but are set aside from the timeline, and the card no longer offers to record steps.
- **A4 Someone else reviewed.** Changes requested and Approved name the reviewer: the recording member by default, or another member under review. The observation is still attributed to the member who recorded it.
- **A5 More details.** The title can be changed on the card while no extension reads the MR.

**Errors**

- **E1 The address is not an MR on the team's GitLab.** Refused: "Paste the address of a merge request under https://gitlab.company.com, for example …/group/project/-/merge_requests/12."
- **E2 The project is not tracked.** Refused, with "Add the project" (UC-21 A5).
- **E3 Balto already follows the MR.** Nothing is added. Its card opens.
- **E4 The step does not fit the MR.** For example approving a merged MR, requesting review from nobody, or the author reviewing their own MR. Refused with the reason.
- **E5 An extension reads the MR.** Recording a step is refused: "An extension reads this MR from GitLab. Change it in GitLab and it shows here within minutes."
- **E6 The Jira key is not a key.** Refused: "A Jira key looks like PAY-123."

**Rules**

- Only metadata is entered: the address, title, Jira key, people and steps. No description, comment or code (constitution article 12).
- A step recorded by hand is never sent to GitLab. Balto still writes nothing to GitLab (constitution article 4).

**Result:** A team can follow its MRs in Balto without any extension, and an extension, when one is connected, takes over without losing the history.

---

#### UC-27 Return to my teams on this device

- **Actor:** Any member
- **Trigger:** The member opens Balto's address again, or wants to switch to another of their teams
- **Precondition:** This device created or joined at least one team (UC-18, UC-02)
- **Why:** Balto has no sign-in. What makes a person a member on a device is the member token that device keeps.

**Main flow**

1. The member opens Balto's address. With one team on the device, Balto opens it. With several, it opens the one used last in this tab, or the start page.
2. The start page, "Your teams on this device", lists the device's teams, most recently opened first, each with the team's name and the member's name and picture. Below are "Create another team" (UC-18) and the text button "Paste a team link" (A3). A device without a team sees a welcome page instead: what Balto does, "Create a team", how it works, and the Chrome extension with this Balto's address to type in its popup (UC-23 A6).
3. The member picks a team. Balto checks the member token and opens Home for that team.
4. Inside the app, the team switcher in the header lists the same teams and "All my teams", which returns to the start page.

**Alternative flows**

- **A1 Use on another device.** In Settings the member chooses "Use on another device". Balto shows a device link, `https://<Balto's address>/device/<team>#<secret>`, as text to copy and as a QR code, with the time it stops working. The member opens it on the other device within 15 minutes. That device gets its own member token for the same member, and adds the team to its list without a join link (UC-19 A1). The link works once. Balto stores only its hash.
- **A2 Two tabs, two teams.** Each browser tab keeps the team it shows, so a member can have two teams open side by side.
- **A3 Paste a link.** On the start page the member chooses "Paste a team link" and pastes a join link or a device link they received, instead of opening it. Opening the link is the usual way, so the field waits behind that button, except in the installed app, where it is open from the start.

**Errors**

- **E1 The device link does not work.** It is wrong, was already used, or is older than 15 minutes. Balto answers as UC-02 E1, `link_invalid`, and counts it among the wrong secrets (UC-02 E9). The member makes a new one.
- **E2 The member token stopped working.** The member left, was removed, or forgot the device elsewhere (UC-02 A4, E6). Balto answers 401. The device removes the team from its list and shows the start page.
- **E3 The browser keeps nothing.** Storage is blocked or cleared, for example in a private window. The device list is empty, and the member opens a device link from a device that still has the team (A1). Joining through the team link again would create a second member (UC-02 A2).
- **E4 Too many tries from one network address.** As in UC-02 E9.

**Rules**

- The device list lives only in the browser. Balto's server never lists the teams of a device, and one device's list tells another nothing.
- A member token is sent only to Balto's own address, in the `Authorization` header. The web app loads nothing from another address, so no other script can read it.

**Result:** A member opens Balto and is in their team, on every device they use, without a password and without a mailbox.

## 5. Notification ladder

| Moment | Who is told | How |
|---|---|---|
| Reviewer assigned | Reviewer | One notification at their next working moment or review window |
| Reviewer assigned | Author | In-app update, and the single chat message for the MR |
| 50% of the response target | Reviewer | Queue highlight only |
| Target missed | The holder, reviewer or author | One reminder with actions: Review, Commit to a time, Can't review |
| Target plus buffer | Author | Offer to reassign |
| Commitment missed | Reviewer and author | Reminder to the reviewer, reassign offer to the author |
| Daily | Team | One digest, oldest waiting MRs first |
| Last working day of the week | Each holder | List of what would wait over the weekend |
| Urgent MR | Reviewer | Immediately, bypassing review windows |
| Automated checks leave something open | Author | One notification with the next action. Never the reviewer. |
| Low-lane MR merged | Verifier | One notification, then a reminder at the verification target |
| Asked to be a sparring partner | The proposed partner | One notification with actions: Accept, Decline |
| First MR of a ticket with no review plan | The lead | One question per ticket: Sparring, Pool or Anyone. No answer means Anyone. |
| A ticket's only sparring partner is off for more than three working days | The lead | One notification asking for a stand-in |
| Someone joins the team | Team admins | In-app update in Members. No push. |
| An API token expires in seven days | The member | In the app and in the extension. No push. |
| The extension's reader is out of date | Team admins | One notification per GitLab version |

Rules for every notification:

- One person, one MR, with its actions one tap away: as buttons on the notification where the browser shows them, and always on the screen the notification opens.
- Sent only during the recipient's working hours, except urgent ones.
- Counted against the daily cap. Urgent ones are exempt and counted separately.
- Never by mail. Balto sends no mail at all.
- Chat messages are edited in place and struck through on merge.
- A notification handled on one device clears on every device where Balto is open. Elsewhere the next notification for the same MR replaces it, and an old notification opens the MR's current state.

## 6. Computer and phone

Balto is one web application with the same screens on a computer and on a phone. The layout adapts to the screen size, and on a phone Balto can be installed on the Home Screen. Every screen and every action works on both. Nothing is view only because of the screen size. The browser extension is a second, small client for Chrome on a computer: it feeds Balto and adds a panel to GitLab's MR pages. Phones have no extension, so a phone shows what other browsers reported. Every screen is described in the [UI and UX specification](ux/README.md).

| Screen | Computer | Phone |
|---|---|---|
| Home: "Waiting on me" and "My MRs" | Two columns | Two tabs |
| Review queue and review session | Full | Full, with deep link to GitLab |
| MR card with timeline | Full | Full |
| Actions: nudge, reassign, hand off, commit, take, mark urgent | Full | Full, also from the notification, in one tap |
| Calendar: working days, time off, team calendar, review windows | Full | Full. The team calendar is a list. |
| Members: the list of registered developers | Full, with admin actions | Full, with admin actions |
| Projects and the project filter | Full | Full |
| Review plans: tickets I lead, tickets I am sparring partner on | Full | Full, choose a mode or accept as partner from the notification |
| Start page, create a team, join by link, device link | Full | Full, links open in the browser. A device link can be scanned as a QR code. |
| Push notifications, the screen a notification opens, and the inbox | Full | Full. On an iPhone or iPad, push needs Balto on the Home Screen. |
| Settings: API tokens, general sparring partner | Full | Full |
| Browser extension: Balto panel on GitLab MR pages, sync status, connect, GitLab and Jira addresses with "Take from current page" | Chrome on a computer | Not available |
| Insights | Full | Full. The week's summary comes first, the charts stack below. |
| Working agreement, lanes, team setup, team link | Full | Full. The team link can also be shared. |

**What the phone is for:** answering a notification in seconds (commit to a time, hand off, reassign, choose who reviews a ticket, accept as sparring partner), checking what blocks you, and marking yourself away. Reading a diff on a phone works for a small MR through GitLab's mobile site, but the app does not depend on it.

## 7. Errors and edge cases that cut across use cases

| Situation | Behaviour |
|---|---|
| Nobody has GitLab open | MRs keep their last seen state and show its age. Background refresh from any running Chrome keeps them current (UC-24 A5). Reminders wait for a fresh look. |
| No extension is running anywhere (night, weekend) | Nothing is observed and nothing is sent. The first browser to start catches up, with GitLab's own times. |
| GitLab cannot be reached from the browsers | No observations arrive. Stale-data banner. Reminders pause after 30 minutes. Clocks are corrected at the next observation. |
| Balto was down | Extensions keep what they saw and send it when Balto is back. Reminders that became due during the outage are sent once, not replayed one by one. |
| A member's API token expired | That member's extension stops sending and shows "Reconnect". Other members' extensions keep the data current. |
| Only some members have the extension | Balto sees what those browsers see. The member list shows who is connected, and the admin is told when fewer than two are. |
| An extension sends wrong data | Every observation is stored with its sender. An admin can exclude a token's observations and have the timelines rebuilt (UC-23 E5). |
| GitLab or Jira moves to a new address | The admin sets the new base address. Projects and history are kept when it is the same installation (UC-01 A6). |
| A browser other than Chrome | No extension yet. The member uses the Balto app and relies on teammates' browsers for data. |
| A member leaves the team | Their member tokens and API tokens stop working. Their held reviews are reassigned. Their authored MRs go to "Needs owner". They are taken out of every review plan (UC-22 E3). |
| Reviewer and author are the same person, or the only eligible reviewer is the author | Never assigned. Falls to "Needs reviewer". |
| Project with two members and one off | "Needs reviewer" with the return date. The author may wait or ask someone outside the team through GitLab. The team calendar marked the day in advance (UC-12). |
| MR reopened after close | A new timeline segment starts. Earlier history is kept. |
| MR returned to draft | Clocks stop. The reviewer keeps the assignment but gets no reminders. |
| Very large MR (over 1,000 changed files) | Size shown as "1,000+". Highest lane in Phase 3. |
| Public holidays | The admin adds them to the team calendar (UC-12 A5). Clocks pause for everyone. |
| Lead and sparring partner are both off | MRs of the ticket go to the next developer as stand-in. |
| An MR carries the keys of two tickets with different plans | The plan of the first key applies. The card names it, and the lead can change it for that MR (UC-22 A3). |
| The join link leaks | Whoever has it can join at once: there is no approval. The admin rotates the link and removes anyone who should not be in the team (UC-19 E2). |
| A member loses their only device, or clears the browser | Their member token is gone with it. They open a device link made on another device of theirs (UC-27 A1). With no other device, they join again as a new member and an admin removes the old one (UC-20 A5). |
| A lost or stolen device still holds a member token | An admin removes the member (UC-20 A5), which stops every token of theirs, and the member joins again through the link. |
| Balto's server address changes | Join links and device links name the address, so the admin shares the new link. Every extension asks its member for the new Balto address (UC-23). |
| Daylight saving, or a member working from another time zone | Balto keeps Bern time (Europe/Zurich) only. Working hours are read in it, so the clock follows Bern's daylight-saving changes. A member abroad enters their hours as Bern times. |
| The same action from two devices at once | The first wins. The second sees the updated state. |
| A reminder is due but the MR state changed seconds ago | Balto asks for a fresh look immediately before sending (UC-24 A4). |
| The AI reviewer is down or slow | The check times out after 15 minutes. The MR goes to a reviewer marked "AI review missing" and cannot use the Low lane. |
