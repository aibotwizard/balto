# Balto: the review workflow

**Status:** draft for team review · 22 November 2026
**Read with:** [evidence from Google and Meta](evidence-google-meta.md), [use cases](use-cases.md)

This is how a merge request (MR) moves from "an agent wrote it" to "merged and trusted", and what Balto does at each step. Balto learns each step from its browser extension, which reads the MR in GitLab and reports it. Balto's servers connect to neither GitLab nor Jira. It was redesigned after reading what Google and Meta have published about review in the age of AI agents. The changes are marked **R1** to **R10**, matching the table in the evidence document.

## The workflow in one picture

```mermaid
flowchart TB
    prepare["1 Prepare<br/>Author directs the agent, reviews the result,<br/>adds the evidence block"]
    checks["2 Automated checks<br/>Pipeline and AI review run"]
    answer["3 Author answers<br/>Fixes or dismisses each AI finding"]
    lane{"4 Lane<br/>Which human review<br/>does this change need?"}
    review["5 Human review<br/>One named reviewer, by the ticket's<br/>review plan, on a clock"]
    two["5 Human review<br/>Two named reviewers, on a clock"]
    land["6 Land<br/>Author merges in GitLab"]
    verify["7 Verify after merge<br/>One named verifier, on a clock"]
    done["Done"]

    prepare --> checks
    checks -- "findings or missing evidence" --> answer
    answer -- "new push" --> checks
    checks -- "clean" --> lane
    lane -- "Standard" --> review
    lane -- "Sensitive" --> two
    lane -- "Low, Phase 3" --> land
    review -- "changes requested" --> answer
    two -- "changes requested" --> answer
    review -- "approved" --> land
    two -- "approved" --> land
    land -- "Standard or Sensitive" --> done
    land -- "Low" --> verify
    verify -- "verified" --> done
    verify -- "concern raised" --> answer
```

## Step by step

| Step | Whose move | What happens | What Balto does | Why |
|---|---|---|---|---|
| **1 Prepare** | Author | The author directs the agent, reads the result, and fills in the evidence block: purpose, tests run, proof it works. On the MR page the author chooses who reviews the ticket, then clicks "Mark as ready". | Tracks the draft quietly. No clocks. The extension shows Balto's panel on the MR page and reports the click on "Mark as ready" at once. | Google's Chromium policy: authors must understand every change they send, with or without AI. |
| **2 Automated checks** | Pipeline and AI reviewer | The pipeline and the AI reviewer run in GitLab. This takes minutes. | Waits. The extension reports the pipeline result and the count of AI findings. | AI review is fast, and its verdict carries a real risk signal (Google's Sashiko data). |
| **3 Author answers** | Author | The author fixes or dismisses each AI finding, with a reason, in GitLab. | Shows "Answer 3 AI findings" as the author's next action. Does not ask any person to review yet. **(R1)** | Meta's randomized trials: AI output shown to reviewers slowed them; shown to authors only, it did not. |
| **4 Lane** | Balto | A filter of deterministic gates decides which human review the change needs. | Computes the lane. An open critical AI finding, a sensitive path, deleted tests or changed CI configuration can only raise it. **(R4, R5)** | Meta RADAR uses a multi-gate filter. Google's data shows an AI warning predicts later fixes. |
| **5 Human review** | Named reviewer | One named reviewer (two for Sensitive) reviews in GitLab at a natural break, within the team's response target. Who it is follows the ticket's review plan: a sparring partner, someone from a pool, or the next developer. | Names the reviewer within 5 minutes, queues the MR, reminds the holder, offers reassignment. Skips anyone on time off. Shows AI findings as a count only. **(R2, R7)** | Meta's randomized trials on naming one person and on reminders. Evidence from before agents, kept because nothing newer contradicts it. The review modes are the team's own finding. |
| **6 Land** | Author | The author merges, or auto-merge or the merge train does. | Tells the author it is ready, names anything that blocks the merge. Never merges. | One approval record, in GitLab. |
| **7 Verify after merge** | Named verifier | Low lane only. A named person checks the merged change. | Names the verifier, runs a clock, records the result. A concern suspends the Low lane for that kind of work. **(R6)** | Meta RADAR reviews some changes after they land. |

## Who reviews: the review plan

The developer who registers a ticket and opens its MRs, the lead, chooses who reviews it. The choice holds for every MR of the ticket and can be changed for a single MR.

| Mode | Who reviews each MR | Suits |
|---|---|---|
| **Sparring** | The sparring partner the lead named. With several partners, one of them per MR, or all if the lead asks. | Bigger tasks with several MRs, where context matters |
| **Pool** | One person out of a set the lead named: the next developer among them. | Work that only some people can judge |
| **Anyone** | The next developer among everyone on the project. | Bug fixes and small changes. The default when the lead chooses nothing. |

**The next developer** is someone who is free: working, not on time off, not at capacity, under the limit of open reviews. Among those, Balto takes the one with the fewest reviews assigned today, then the fewest in the last five working days. The pick is not random, so the MR card can say why: "Ben: 0 reviews today, 3 this week".

Three things hold in every mode:

- Each MR still has one named reviewer at a time, unless the lead asked every partner to review. A pool is never notified as a group.
- Nobody is assigned on a day they do not work for the team, or during time off. When no partner or pool member is free, the next developer stands in for that MR.
- The response target, the reminders and the reassignment are the same.

The lanes below decide *how many* people must review. The review plan decides *who*.

## The lanes

| Lane | Which changes | Human review | From |
|---|---|---|---|
| **Standard** | Everything, until lanes are switched on. Afterwards: everything that is neither Low nor Sensitive. | One named reviewer before merge | Phase 1 |
| **Sensitive** | Authentication, database migrations, CI configuration, infrastructure. Also any MR where tests were deleted, assertions changed, or a critical AI finding was dismissed. | Two named reviewers before merge: the one the review plan gives, and the next developer as an independent second | Phase 3 |
| **Low** | Narrow path rules (documentation, copy), and kinds of agent work that have earned it. | None before merge. Verified after merge by a named person. | Phase 3, if the team and its auditor agree |

### How a kind of agent work earns the Low lane (R5)

A *work type* is a repeatable kind of agent work with its own MR label, for example dependency updates or lint fixes.

| Rule | Proposed value | Based on |
|---|---|---|
| Track record in the Standard lane | At least 60 days and 30 merged MRs | Meta RADAR's 60-day record |
| Reverts or hotfixes in that record | None | Meta RADAR: zero production incidents |
| MRs where a reviewer requested changes | Under 10% | Meta RADAR: low rejection rate |
| Who promotes it | The team, by changing the working agreement. Balto only proposes. | Constitution: decisions belong to people |
| Daily cap once promoted | 10 MRs a day per work type | Meta RADAR uses daily caps |
| Losing the lane | Automatic on the first revert or failed verification | Meta RADAR requires the record to hold |

The 60 days come from Meta. The other numbers are our starting proposals.

## Team rules that go with the workflow

| Rule | Evidence |
|---|---|
| **No review request by chat link.** Balto names the reviewer. | Meta: naming one person cut time in review by 11.6% |
| **Respond within the team's target; review at natural breaks.** | Google guidance: one business day at most, no interruption of focused work |
| **"Approved with comments" is a complete response.** Optional comments do not start a new round. | Google guidance; Google's "conditional approval" account |
| **A human reply gets a human reply.** The accountable human answers review comments, not the agent alone. | Google's Chromium policy |
| **The accountable human never reviews their own agent's MR.** An agent's approval never counts as a person's. **(R10)** | Google's Chromium policy; Meta's WhatsCode recommendation that reviewers own what they approve |
| **A limit on open reviews per person.** Someone at the limit is skipped by assignment. **(R8)** | Google's DORA insight on reviewer cognitive load |
| **Keep MRs small, and watch that agents keep them small.** **(R8)** | Meta: lines per change doubled in a year. Google: small batches are "a critical countermeasure" |
| **The lead chooses who reviews a ticket: sparring partners, a pool, or anyone.** Bigger tasks get a sparring partner. Bug fixes and small changes go to the next developer. **(R7)** | The team's own experience. Meta's WhatsCode: a dedicated reviewer accepted far more AI changes than spread-out owners. No controlled comparison exists, so Insights reports each mode separately. |
| **Install the extension and stay signed in to GitLab in Chrome.** Balto knows only what the team's browsers have seen. | Every MR shows when it was last seen. Reminders wait for a fresh look. |
| **Keep your calendar current.** Working days and time off decide who can be assigned. | Meta: the day of the week was the strongest predictor of review time. A review assigned to someone on leave is the 10-day wait this tool exists to remove. |

## What changed from the first design

| Before | Now | Reason |
|---|---|---|
| The review clock started when the pipeline was green. | It starts when the pipeline is green **and** the author has answered the AI findings. | R1 |
| AI review was a Phase 3 extra shown on the reviewer's card. | AI review is a step before any person is asked (Phase 2). Reviewers see a count only. | R1 |
| The Low lane was one path rule. | The Low lane is a filter of gates, earned per work type, capped, and lost on the first revert. | R5 |
| Low-lane MRs were listed for sampling. | Each Low-lane MR is verified after merge by a named person on a clock. | R6 |
| The AI classifier could raise a lane. | Any AI verdict can raise a lane, and "merged despite a critical AI finding" is a health check. | R4 |
| Reviewer capacity was a manual status. | A limit on open reviews also applies automatically. | R8 |
| Insights reported agent-written MRs separately. | Insights also compare before and after every change to the working agreement. | R3 |
| The team picked one assignment mode: round-robin or a weekly duty reviewer. | The lead chooses per ticket: sparring partners, a pool, or anyone. The next developer is the free person with the fewest reviews today and lately. | The team's finding, R7 |
| "Away" was a status each person set. | A calendar holds working days, time off and team holidays. Nobody is assigned on a day off. | The team's request |
| People signed in with GitLab, and the roster was imported. | People join a team by opening its shared link and giving their name. An admin can rotate the link and remove members. (Until 26 November 2026: a verified corporate address and an invite link.) | The team's request |
| Balto's servers connected to GitLab and Jira: webhooks, a service account, a Jira flag. | A browser extension reads MR metadata from the pages developers open and sends it through a token-protected API. Balto's servers connect to neither and write nothing to either. | The team's decision |
| The review clock started from a GitLab event. | The author clicks "Mark as ready" in GitLab and the extension reports it. The lead can choose the reviewer in a Balto panel on the same page. | The team's request |
| One team, one list of reviewers. | A team has several projects. Members are allocated to projects and review only there. | The team's request |

What did not change: one named holder, the reminder ladder, the review queue, working hours as the unit of time, no prediction of review duration, and Balto never approving or merging.

## What the extension design costs

Balto is as current as the last browser that looked. A review approved on a phone, or a merge by auto-merge at night, reaches Balto when a computer with the extension next looks at that MR. Three things keep this honest: every MR shows when it was last seen, the timeline uses GitLab's own times so a late observation is still placed correctly, and no reminder goes out before a browser has confirmed that the MR is still waiting.
