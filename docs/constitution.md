# Balto: constitution

**Status:** draft for team review · 22 November 2026 · articles 3, 11, 15 and 24 amended for the self-hosted version on 26 November 2026

These are the rules that every product decision, design and code change must follow, whether a person or an AI agent makes it. They are short on purpose. When a rule and a feature request conflict, the rule wins until the team amends it.

Each article gives the rule, the reason, and how we check it.

## Part 1: Product

### Article 1: One named holder at all times

Every open MR has exactly one answer to "whose move is it?": the author, a named reviewer, or the pipeline. "Nobody" is an error state that Balto removes within minutes.

- **Why:** Naming one person instead of a group cut review time by 11.6% in Meta's randomized trial. A link in chat names nobody.
- **Check:** The measure "MRs with no named reviewer 10 minutes after becoming ready" stays at zero.

### Article 2: Bounded wait, not instant review

Reviewers respond within the team's target and review at natural breaks. Balto never asks anyone to drop focused work, except for an MR marked urgent.

- **Why:** Interruptions are expensive for the reviewer, and waiting is expensive for the author. The research supports a bound, not zero.
- **Check:** No feature notifies outside working hours or review windows unless the MR is urgent.

### Article 3: One person, one MR, one message

A notification goes to the holder, about one MR, with the action on it, by push, chat or the in-app inbox. Balto sends no mail of any kind. Each person has a daily cap. Messages are edited in place, never repeated. A reminder is never sent for an MR with recent activity.

- **Why:** Attention is a fixed budget. Broadcasts are what created the problem.
- **Check:** No notification is addressed to a group, except the daily digest.

### Article 4: GitLab is the source of truth

GitLab holds the MRs, the approvals and the merges. Balto's servers do not connect to GitLab or Jira and write nothing to either. Balto's browser extension reads MR metadata from pages its user has open, and changes GitLab in one way only: it sets the reviewer field after its user clicks. Members can also enter an MR's metadata and steps by hand in the app (UC-26); nothing entered by hand is sent to GitLab. **Balto never approves and never merges.**

- **Why:** One approval record keeps audits simple and keeps trust in the tool.
- **Check:** The backend imports no GitLab or Jira client. The extension's reader interface has no approve, merge or comment operation.

### Article 5: Team numbers are shared, individual numbers are private

The team sees team-level numbers, current review load, and who is off on which day. A person's own speed numbers are visible only to that person, and so is the reason for their time off. There are no rankings and no leaderboards.

- **Why:** Among principal engineers, a tool that feels like surveillance is ignored or gamed.
- **Check:** No API response and no screen returns another person's response times.

### Article 6: Speed is always paired with a health check

Every speed number is shown next to a number that would reveal rushed approvals: approvals without comments on larger MRs, approvals within a minute, reverts after merge.

- **Why:** A drive-by "LGTM" is the predictable way to game a speed target.
- **Check:** The Insights screen never shows a speed metric alone.

### Article 7: Working hours are the unit of time

Every clock, target and metric counts the holder's working hours. All of Balto keeps one time, Bern time (Europe/Zurich): working hours are read in it and every date and time is shown in it. Weekends, holidays, time off, days a person does not work for the team, and off-hours do not count. Nobody is assigned a review on such a day.

- **Why:** Day of the week was the strongest predictor of review time at Meta. Counting weekends punishes people for not working them.
- **Check:** No duration is stored or shown in wall-clock hours without its working-hours value.

### Article 8: Evidence before features

Every feature traces to a use case in [use-cases.md](use-cases.md). Every use case traces to the research report or to data the team has measured with Balto. We do not build what the evidence argues against: duration prediction, a custom reviewer recommender, per-MR chat channels, leaderboards.

- **Why:** The fixes that worked in experiments were simple. Most tempting additions did nothing.
- **Check:** An MR without a use case ID in its title is not reviewed.

## Part 2: Engineering

### Article 9: The timeline is derived, never edited

Balto stores the observations it receives as they arrived and never changes them, each with the member who sent it. An MR's state, holder and timeline are computed from those observations by pure rules, using the times GitLab recorded. Changing a rule means replaying the observations, not patching rows.

- **Why:** The timeline is the product. If it can be rebuilt, it can be trusted, tested and corrected.
- **Check:** The timeline engine has no database or network access. Replaying stored observations reproduces the stored timeline. The same history observed late gives the same timeline.

### Article 10: Silent is better than wrong

Balto knows only what its members' browsers have seen and what its members recorded by hand (UC-26). A step recorded by hand counts as a fresh look. Every MR shows when it was last seen. When that is too long ago, Balto asks for a fresh look, holds its reminders and says so on screen. It does not guess, and neither does the extension: when it cannot read a page, it sends nothing.

- **Why:** One reminder to someone who already did the review costs more trust than ten late ones.
- **Check:** No reminder is sent on an observation older than 30 minutes. A fresh look is requested immediately before sending.

### Article 11: Everything that enters or leaves is minimal, idempotent and attributed

MR data enters Balto only through its public API, or as a member's hand entry in the app (UC-26), and every observation is recorded with the member, and the token if any, that sent it. When an extension has read an MR, its readings take precedence over hand entries. Sending the same observation twice changes nothing. What Balto sends out, to chat and push, does the least possible and is recorded with the person or rule that caused it.

- **Why:** An observation is one member's browser speaking. The team must be able to see who said what, and to set a leaked token's data aside.
- **Check:** No table row about an MR exists without an observation or a recorded action behind it.

### Article 12: Balto stores metadata, not source code

Balto stores MR titles, paths, sizes, states and timestamps. It does not store diffs, file contents, comment text or description text, and the extension never sends them. The extension reads only the team's GitLab and Jira addresses, and only projects a member chose to track. Push notifications can be set to carry no MR title.

- **Why:** It keeps Balto out of scope for source-code security reviews, and push messages pass through Apple and Google.
- **Check:** No table has a column for diff or file content. The public API has no field for them and refuses unknown fields.

### Article 13: One codebase, the same behaviour everywhere

Web, iOS and Android are built from one client codebase and call one API. A use case behaves the same on each. Differences are limited to layout and to what the use-case catalogue marks as web-only. The browser extension is a separate, small codebase that calls the same API and holds no rules either.

- **Why:** Two implementations of the same rule drift apart.
- **Check:** Business rules live in the backend. Neither the client nor the extension holds holder, clock or assignment logic.

### Article 14: Tests are named after the use cases

Every main flow, alternative flow and error in [use-cases.md](use-cases.md) has at least one automated test that carries its ID, for example `UC-05 A3` or `UC-09 E2`. The test exists before the behaviour merges.

- **Why:** The use cases are the specification. Tests that name them keep the two in step.
- **Check:** CI reports which use-case IDs have no test.

### Article 15: Least privilege

Balto's servers hold no credentials for GitLab or Jira. The extension asks for access only to the team's GitLab and Jira addresses and to the Balto address its member sets. A member's API token has named rights and an expiry, can never do more than the member, is shown once and is stored as a hash. People join a team only by opening its join link, and a device opened with a one-time device link acts as the member who made it. There is no password, no sign-in and no mail. Balto keeps join secrets, device links, member tokens and API tokens only as hashes keyed with the server's pepper. Balto never accepts a team named in an address or a body without a member token or an API token that belongs to that team. Requests without a known token, and wrong secrets, are limited per network address. A team's data is visible only to its members.

- **Check:** The extension's permissions and the token rights are reviewed whenever either changes. A test calls every app endpoint with another team's member token and gets 404.

## Part 3: How we work on Balto

### Article 16: We use Balto to build Balto

From Phase 1, every MR in this repository goes through Balto: one named reviewer, the team's response target, no review requests by chat link.

### Article 17: An agent's work has an accountable human

Every MR written by an agent names the person who directed it. That person answers for the change. An agent's approval never counts as a person's approval.

### Article 18: An MR carries its evidence

Every MR states its purpose, the use-case IDs it implements, the tests that were run, and proof that the change works. The author's job is to deliver a change they have shown to work.

### Article 19: Documents change with the behaviour

A change in behaviour updates [use-cases.md](use-cases.md) in the same MR. A change in structure updates the [architecture](architecture/README.md) documents in the same MR.

## Part 4: AI in the review loop

These articles follow from what Google and Meta have published about review in the age of AI agents. The sources are in [evidence-google-meta.md](evidence-google-meta.md).

### Article 20: AI output goes to the author first

A person is asked to review only after the author has answered the AI reviewer's findings. Reviewers see how many findings there were, not the findings. An AI finding never notifies a reviewer.

- **Why:** In Meta's randomized trials, AI output shown to reviewers made reviews 5.5% slower. Shown to authors only, it did not.
- **Check:** No reviewer screen expands AI findings. No notification about an AI finding goes to anyone but the author.

### Article 21: AI can raise caution, never lower it

An AI verdict may move an MR to a stricter lane or flag it for the reviewer. It may never remove a required human review by itself. Deterministic rules decide the least review an MR gets.

- **Why:** A clean AI review predicts fewer later fixes (Google's Linux kernel data), so the signal is worth using. A wrong "safe" from a model must not be able to skip a person.
- **Check:** The lane rules contain no path where a model's output alone lowers a lane.

### Article 22: Autonomy is earned, capped and revocable

A kind of agent work lands without a reviewer only after it has built a clean track record under normal review, only up to a daily cap, and only while that record holds. People promote it; one revert or failed verification suspends it automatically. Every such change is verified after merge by a named person, unless the team has recorded a decision to waive that.

- **Why:** This is how Meta runs its low-risk lane, and the evidence that it is safe is observational and from one company.
- **Check:** No work type is in the Low lane without a recorded team decision and a track record that currently meets the rule.

### Article 23: Balto measures its own effect

Neither Google nor Meta has re-tested naming a reviewer, reminders or review queues on agent-written code. So Balto reports agent-written MRs separately, versions every change to the working agreement, and shows the numbers before and after each change.

- **Why:** The team should know whether its practices work for its own agentic work, not assume it from older studies.
- **Check:** Every Insights number can be split by agent-written and human-written, and by agreement version.

## Part 5: Running Balto

### Article 24: Balto runs as one small program on the company's own server

Balto is one program, `balto`, with its data in one SQLite file, on a server the company runs. A reverse proxy (Caddy or Nginx) in front of it provides HTTPS. Balto calls no outside service and needs no licence, account or subscription. The only outgoing connections it may make are the notification channels: the browsers' push services and the team's chat tool, through the dispatcher. It depends on one module beyond Go's standard library, `modernc.org/sqlite`, and stays under 50 MB of memory when idle. No design, dependency or setting may need a second server process, a database server, a cloud product or anything that costs money.

- **Why:** The team decided on 26 November 2026 to run Balto itself, inside the company, with no cloud account, no mail and no identity provider. One program and one file are what one person can install, back up and upgrade.
- **Check:** `go.mod` lists exactly one requirement. The build gives one static binary (`CGO_ENABLED=0`). The idle memory is measured with each release. Every MR that adds a dependency, a process or an outgoing connection states why in "Decisions made", and needs a person's approval. Adding an outside service is an amendment to this article, not a setting.

## Amendments

Any team member proposes an amendment as an MR against this file, stating the article, the change and the reason. It is adopted when two other team members approve it. The team reviews the constitution at the end of each delivery phase.

| Date | Articles | Change | Reason | State |
|---|---|---|---|---|
| 22 November 2026 | 4, 10, 11 | Members may enter an MR and its steps by hand in the app (UC-26). Hand entries are observations attributed to the member, count as a fresh look, and give way to an extension's readings. | The team decided Balto must be usable without the browser extension. | Proposed: needs the approval of two team members |
| 26 November 2026 | 15 | Two more ways to sign in: "Continue with Microsoft" through Firebase Authentication, trusted because the app is registered single-tenant in the company's Microsoft Entra; and a six-digit code that Balto mails itself, stored as a hash. The sentence "issues no sign-in codes" is removed. | The company's mail filter blocks Firebase's sign-in email and the corporate addresses are Microsoft 365 accounts, not Google accounts, so no member could sign in. The owner asked for both on 26 November 2026, reversing the decision of 25 November against codes. | Proposed by the owner: needs the approval of two team members |
| 26 November 2026 | 3, 11, 15, 24 | Balto becomes self-hosted: one Go program with one SQLite file on the company's own server. Article 24 "Balto costs nothing to run" becomes "Balto runs as one small program on the company's own server". Article 15: sign-in through Firebase Authentication, the sign-in code, verified addresses and invite tokens are replaced by joining through the team's link, member tokens and one-time device links, all stored as hashes. Articles 3 and 11: Balto sends no mail at all. The 26 November entry above for article 15 is superseded by this one. | The owner asked for Balto to run inside the company with no cloud, no email and no identity provider, and for people to join a team by its shared link (`ROADMAP.md`). | Proposed by the owner: needs the approval of two team members |
