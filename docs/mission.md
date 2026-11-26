# Balto: mission

<img src="balto-logo.svg" width="72" alt="Balto logo: the face of a sled dog">

**Status:** draft for team review · 22 November 2026
Balto is named after the sled dog that led the final leg of the 1925 serum relay to Nome: a delivery that arrived because every leg had someone responsible for it.

![How Balto works](how-balto-works.svg)

## Mission

**No developer waits on a review that nobody owns.**

Balto makes sure every MR always has one named person whose move it is, tells that person at a sensible time, and gives the blocked developer a way to get moving again without chasing people in chat.

## The problem

We are a team of principal engineers and architects who build with AI agents. We already split work into small MRs, so each review is easy to read. What blocks us is the wait:

- A review takes 10 minutes one day and 10 days another.
- An MR link posted in chat belongs to nobody, so nobody is responsible when it sits.
- The author is blocked for days, or starts something else and pays for the context switch.
- Agents multiply the number of MRs, so every one of these costs grows.

## What the research says

The full findings are in the [research report](../reports/Code%20review%20latency%20in%20agentic%20teams.md). The ones this product is built on:

| Finding | Source in the report |
|---|---|
| Long waits come from unclear ownership and reviewer availability, not from MR size. | Meta FSE 2022; Kudrjavets et al. 2022 (845K PRs) |
| Assigning one named person instead of a group cut review time by 11.6% with no extra reviewer effort. Picking the *best* person added almost nothing. | Meta randomized trial, 12.5k authors |
| A reminder sent to whoever is actually blocking cut resolution time by 60% on overdue PRs. | Microsoft randomized trial, 8,500 PRs |
| Serving the next MR right after a review raised review actions by 17%. | Meta production data |
| Developers judge review speed by their slowest 25% of reviews (about 24 hours and beyond), not by the average. | Meta survey matched to telemetry |
| Interrupting a reviewer is costly: only 10% resume coding within a minute. The goal is a bounded wait, not an instant review. | Parnin & Rugaber; Google review guidance |
| Agents multiply MRs. Agent-written PRs wait 17.6 hours for pickup against 3.4 hours for others (slowest 25%, vendor data). | LinearB 2026 benchmarks |

### How current is this evidence?

We checked what Microsoft, Google and Meta have published since AI agents began writing code. The Google and Meta findings are written up in [evidence from Google and Meta](evidence-google-meta.md). The raw research notes are kept outside the repository.

**None of the three has re-tested the ownership and reminder fixes on agent-written code.** The 11.6%, 60% and 17% results above are from 2020–2023, before agents. They are still the best controlled evidence on review waiting time, and nothing published since contradicts them, but they are not proven for agentic work.

What the three have published from the agent era is about changing who or what reviews, and almost all of it is observational or self-reported:

| Finding | Company, year | Kind of evidence | What it means for Balto |
|---|---|---|---|
| Agents raised merged PRs per engineer by 24%. Review time and reviewer load were not measured. | Microsoft, 2026 | Quasi-experiment, tens of thousands of engineers | Volume grows; the effect on review is unmeasured even at Microsoft. Balto measures it for us. |
| Agent-written PRs in dotnet/runtime merged 67.9% of the time against 87.1% for human PRs, drew more comments, and 44% of the closed ones were abandoned. The top 10 reviewers wrote 61% of comments. | Microsoft .NET, 2026 | Observational, 878 PRs | Report agent-written MRs separately and show review load, so a few reviewers do not carry it all. |
| A system that lands low-risk changes without human review handled 331,720 diffs, with fewer reverts and incidents. Most were written by bots or agents. | Meta (RADAR), 2026 | Observational; the paper says it is not a causal estimate | Shapes the Low lane (UC-15, UC-17): a filter of gates, earned per kind of agent work, capped, and verified after merge. |
| Showing AI-suggested fixes to *reviewers* made reviews 5.5% slower. Showing them to *authors only* removed the slowdown. | Meta, 2025 | Two randomized trials, on human-written code | AI review output goes to the author first, and a person is asked only afterwards (UC-16). |
| An AI reviewer made median PR completion 10–20% faster. | Microsoft, 2025 | Self-report, method not published | Weak support for AI first-pass review. |
| Reviewer cognitive load is up with AI-written code. | Google (DORA), 2026 | Qualitative survey | Protect reviewer attention: caps, review windows, no broadcast. |

The three companies disagree on whether AI may approve a change. Meta waives human review for a gated subset. GitHub lets AI approvals count if an admin turns it on. Google's public material keeps a human approver on every change. Balto takes the cautious position: an agent's approval never counts as a person's ([constitution](constitution.md), article 17).

Because the controlled evidence predates agents, Balto tags agent-written MRs and records its own data from Phase 0, so the team can see whether these fixes hold for agentic work.

## What Balto does

1. **Tracks every MR and whose move it is**: author, reviewer, pipeline or nobody, and for how long in working hours.
2. **Names one reviewer** for every MR, within minutes of the author answering the automated checks: the pipeline and the AI reviewer. The developer who leads a ticket chooses how: a sparring partner for a bigger task, a pool of people, or anyone who is free and has had the fewest reviews lately. Nobody is assigned on a day off.
3. **Helps the blocked person get unblocked**: a response target, one targeted reminder to whoever holds the MR, and one-tap reassignment when the target is missed.
4. **Shows the team its slow tail**: how many MRs wait too long, where the time goes, and whether the team's own agreement holds.

It runs as one web application on computers and phones, installable from the browser, with a browser extension for Chrome. The extension reads MR metadata from the GitLab pages developers open and sends it to Balto, so Balto's servers need no connection to GitLab or Jira. Balto is also usable without the extension: members add an MR by its link and record its steps by hand (UC-26). It runs on the company's own server as one small program: one Go binary with its data in one SQLite file, behind Caddy or Nginx, with the web app embedded and the worker inside the same process. Developers join their team by opening its shared link, with no account and no password, and can work in several projects.

## Who it is for

| Person | What they get |
|---|---|
| **Author** | "My MRs": who holds each one, for how long, and one action to unblock it. |
| **Reviewer** | One queue sorted by time left, reviewed at natural breaks, with the next MR served after each review. |
| **Team** | Numbers on the slow tail and a working agreement the team sets for itself. |

Every person is both author and reviewer. For an MR written by an agent, the author is the person directing the agent.

## What Balto is not

| Not this | Why |
|---|---|
| A replacement for GitLab's review screen | Reading diffs, approving and merging stay in GitLab. |
| A tool that approves or merges | One approval record, in GitLab, which audits rely on. |
| A productivity scoreboard | Rankings invite rushed approvals and feel like surveillance. |
| A predictor of review duration | Meta tried and could not. Fixed thresholds work better. |
| A custom "best reviewer" recommender | Recommender quality barely changed review time in Meta's trial. |

## What success looks like

Measured at team level, in working hours, against a baseline taken before anything changes:

| Measure | Starting target |
|---|---|
| Reviews answered within the team's response target | 90% |
| MRs that waited more than 24 working hours | Under 5% |
| MRs with no named reviewer 10 minutes after becoming ready | None |
| Approvals with no comments on larger MRs, approvals within a minute, reverts after merge | No increase |

The targets are proposals until the baseline shows whether they are realistic. The last row matters as much as the first three: speed that comes from rushed approvals is a failure.

## Where to go next

- [Workflow](workflow.md): how a review moves from an agent-written change to merged and verified
- [Evidence from Google and Meta](evidence-google-meta.md): the findings behind the workflow
- [Constitution](constitution.md): the rules every decision and every change must follow
- [Use cases](use-cases.md): what people do with Balto, with alternative flows and errors
- [UI and UX specification](ux/README.md): every screen, on a phone and on a computer
- [Architecture](architecture/README.md): the C4 model, levels 1 to 4
- [Plan](plan.md): phases, exit criteria, risks and open decisions
