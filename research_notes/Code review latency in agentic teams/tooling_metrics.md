# Code Review Tooling Landscape, Metrics, UX Patterns, Pitfalls, and GitLab API Capabilities

Research date: 2026-11-22. Most product-feature claims come from vendor docs or marketing and are flagged as such. Benchmarks from LinearB, Swarmia and DX are vendor-sourced.

## 1. Products: what existing tools offer for review tracking and unblocking, and how users react

### Takeaway
The market splits into four groups. (1) Engineering-intelligence and analytics platforms: LinearB, Swarmia, Jellyfish, DX, Haystack. (2) Chat-nudge bots: Axolo, the former Pull Reminders, and GitHub scheduled reminders. (3) Review-workflow tools: Graphite's inbox and stacks, Aviator FlexReview. (4) Merge-automation tools: Graphite, Aviator and Mergify merge queues, GitLab merge trains. Almost all of the third-party innovation targets GitHub first. For a GitLab shop, the realistic third-party options are LinearB (WorkerB and gitStream support GitLab), Axolo (has a GitLab Slack app), and GitLab's native features. Several earlier tools (Pull Panda, Reviewpad) have been shut down or absorbed.

### Cited Findings

**LinearB (WorkerB + gitStream)**: vendor docs
- WorkerB shows an "Estimated Review Time" for each PR in personal Slack alerts, Slack commands, and some team alerts. It works with GitHub, GitLab and Bitbucket Cloud. The estimate is learned first from the team's review history, then from the individual reviewer's own activity. — [LinearB help: WorkerB Estimated Review Time](https://linearb.helpdocs.io/article/7d9makf1og-worker-b-estimated-review-time)
- Very small PRs (about 5 lines or fewer; the docs give inconsistent cutoffs) can be approved inline from a Slack DM. This requires GitHub. LinearB won't approve if a change or comment was submitted after the alert. — [LinearB help: WorkerB inline approval](https://linearb.helpdocs.io/article/iplti0ts1j-worker-b-inline-approval)
- When a team is requested as reviewer, WorkerB DMs up to 5 team members with the PR link and estimated review time. Slack commands such as "Reviews" list the PRs awaiting your review. — [LinearB help: sharing unassigned PRs](https://linearb.helpdocs.io/article/2n2ohnx85s-worker-b-sharing-unassigned-prs); [LinearB WorkerB feature](https://linearb.helpdocs.io/article/ym52j5lp7c-feature-worker-b)
- gitStream is YAML-based "continuous merge" automation. Its default config labels PRs with an estimated time-to-review from an ML model "trained on millions of PRs". It can auto-approve safe changes (docs, tests, formatting, one-line fixes). — [gitStream GitHub repo](https://github.com/linear-b/gitstream); [LinearB blog: continuous merge](https://linearb.io/blog/continuous-merge/)
- LinearB's blog argues that showing estimated review time up front improves pickup, because reviewers can fit short reviews into small gaps. This is a vendor claim. — [LinearB blog: estimated review time](https://linearb.io/blog/why-estimated-review-time-improves-pull-requests-and-reduces-cycle-time)
- In third-party comparisons, LinearB is the tool most often linked to surveillance concerns. One comparison quotes a senior engineer saying the tool seems to "track them rather than help them". The Reddit attribution for that quote is unverified. — [Exceeds AI: DX vs LinearB vs Swarmia](https://blog.exceeds.ai/dx-linearb-swarmia-getdx-comparison/) (a competitor's blog)

**Swarmia**: vendor docs
- Teams set "working agreements" such as reviewing PRs within 24 hours (other docs give 48 hours). Swarmia notifies the right people when something slips, and exceptions are reviewed in retrospectives. — [Swarmia: Working agreements](https://www.swarmia.com/product/working-agreements/); [Swarmia help: Review code faster](https://help.swarmia.com/review-code-faster)
- Notifications in Slack or Microsoft Teams:
  - Team-channel post when a team's review is requested.
  - Personal DM when an individual's review is requested.
  - Daily team digest of in-progress PRs and PRs needing attention.
  - Alerts are timed to land "after CI checks pass, when someone requests your review, or when a PR you've reviewed has been updated."
  - When the review is done and the PR is merged, the original Slack message is struck through instead of a new message being sent, which reduces noise.
  — [Swarmia help: Review code faster](https://help.swarmia.com/review-code-faster); [Swarmia: Improve pull request flow](https://help.swarmia.com/use-cases/improve-pull-request-flow)
- Swarmia claims that using working agreements together with its Slack notifications has a "proven correlation" with faster code reviews and lower cycle times, based on its own data from 500+ teams. This is vendor research, correlational, and not independently verified. — [Swarmia: Working agreements](https://www.swarmia.com/product/working-agreements/)
- Swarmia calls PR review time "a reliable leading indicator of total cycle time." It shows a review-time scatter plot, PR age, and WIP (number of open PRs). — [Swarmia help: Review code faster](https://help.swarmia.com/review-code-faster)
- Third-party comparisons describe Swarmia as the best-received tool among developers. Reasons given: team-level metrics by default, individual data kept private, and team-chosen working agreements. One source warns its Slack nudges can be noisy. — [Exceeds AI comparison](https://blog.exceeds.ai/dx-linearb-swarmia-getdx-comparison/); [getglueapp comparison](https://getglueapp.com/blog/linearb-vs-jellyfish-vs-swarmia)

**Graphite**: GitHub-only
- The PR inbox works "like an email client." The docs describe five or six default sections (needs your review, approved, changes requested, and so on). Each row shows approval state, merge conflicts, CI status and reviewer status. Users can create custom sections with boolean filters, reorder them by drag-and-drop, and share them with teammates. — [Graphite docs: Evaluating tools](https://graphite.com/docs/evaluating-tools); [Graphite docs: Customize PR inbox](https://graphite.com/docs/customize-pr-inbox)
- Slack notifications fire in real time for reviews, comment replies and merge status. Event types are configurable, and small PRs can be reviewed directly from Slack. — [Graphite: notifications](https://graphite.dev/features/notifications)
- Stacked PRs are managed through the `gt` CLI. The merge queue is stack-aware: it batches, tests in parallel and lands PRs in order, and it is incompatible with GitHub's native merge queue. — [Graphite guide: merge queue](https://graphite.com/guides/merge-queue-tools-options); [Contrary Research: Graphite](https://research.contrary.com/company/graphite)
- Insights (labelled beta in the docs) tracks PRs merged, PRs merged per person and PRs reviewed per person, with saved and shared views filterable by user. — [Graphite docs: Insights](https://graphite.dev/docs/insights)
- Pricing conflicts across sources: Team plan at $40/user/month vs $18/user/month. Unverified. — [reviewaitool 2026 review](https://blog.reviewaitool.com/2026/04/10/graphite-review-2026/); [makerstack review](https://makerstack.co/reviews/graphite-review/)

**Aviator (FlexReview, MergeQueue)**: vendor docs, GitHub-focused
- FlexReview offers three reviewer-assignment modes: expert review, on-call rotation, and load balancing. It adds reviewers as needed to satisfy CODEOWNERS. — [Aviator docs: reviewer suggestion and assignment](https://docs.aviator.co/flexreview/concepts/reviewer-suggestion-and-assignment); [Aviator changelog: FlexReview Teams](https://changelog.aviator.co/p/flexreview-teams-manage-code-review?open=false)
- Review SLOs set a target reviewer response time. A dashboard shows the share of PRs within SLO, and teams can set expected PR sizes and turnaround times. If the primary reviewer misses the SLO, FlexReview can auto-assign an alternate. This is the clearest productized "escalation ladder." — [Aviator docs: SLO management](https://docs.aviator.co/flexreview/concepts/slo-management); [aviator.co/flexreview](https://aviator.co/flexreview)
- Aviator's homepage now leads with "Aviator Verify — replace code reviews with verified intent", a shift in positioning toward AI. — [aviator.co](https://www.aviator.co)

**Axolo**: Slack app for GitHub and GitLab
- Opens a temporary Slack channel for each PR, with two-way sync of comments. Sends status-dependent reminders that @mention the engineers who need to act. — [Axolo: PR reminder features](https://axolo.co/features/slack-github-pull-request-reminder); [Slack Marketplace: Axolo for GitHub/GitLab](https://slack.com/apps/A01RP0R62N7-axolo-for-github-gitlab); [YC launch](https://www.ycombinator.com/launches/Gi1-axolo-github-slack-two-way-synchronization)
- G2 reviewers say it reduced missed notifications. One criticism: the daily review reminder time did not adjust for Daylight Saving Time. Review volume is small. — [G2: Axolo](https://www.g2.com/products/axolo)

**Pull Panda / Pull Reminders / Pull Assigner**: discontinued
- GitHub acquired Pull Panda in 2019 and made it free. Pull Panda and Pull Analytics were later shut down, effective immediately, in 2022 (originally scheduled for June 21, 2022). GitHub said Pull Analytics had no direct replacement. Pull Reminders became GitHub "scheduled reminders" and Pull Assigner became native "code review assignment." — [GitHub changelog: Pull Panda is shutting down](https://github.blog/changelog/2022-03-23-pull-panda-is-shutting-down/); [Techmeme](https://www.techmeme.com/190618/p37)
- Pull Reminders sent Slack notices for review assignment, approval or changes requested, comments, mentions, merge conflicts and failed CI. — [G2: Pull Reminders](https://g2.com/products/pull-reminders/reviews)
- GitHub scheduled reminders, the successor, are a useful reference design:
  - Filters: required labels, ignored labels, ignored terms, "minimum age" (hours), "minimum staleness", ignore drafts, ignore approved PRs.
  - Caps: up to 5 repos per reminder and the 20 oldest PRs per repo.
  - Users can opt into real-time alerts.
  — [GitHub docs: org scheduled reminders](https://docs.github.com/en/organizations/managing-organization-settings/managing-scheduled-reminders-for-your-organization); [GitHub docs: team reminders](https://docs.github.com/en/organizations/organizing-members-into-teams/managing-scheduled-reminders-for-your-team)

**Reviewpad**
- Snyk acquired Reviewpad in October 2023, and the project was shut down. — [Reviewpad GitHub org](https://github.com/reviewpad)

**Mergify**
- A merge queue with priorities, batching, and monorepo scopes. Mergify's co-founder stated it is "not pursuing GitLab support anytime soon." Recent changelog entries are GitHub-only, for example GitHub stacked PRs in Aug 2026. — [Julien Danjou: "There's almost no GitLab"](https://julien.danjou.info/p/theres-almost-no-gitlab); [Mergify changelog 2026-08-12](https://docs.mergify.com/changelog/2026-08-12-merge-github-stacked-pull-requests-with-the-merge-queue/)

**Haystack**
- GitHub-based, team-level analytics: cycle time, deploy frequency, CFR. Real-time Slack alerts for "PRs stuck in review" and burnout, plus configurable "PR risks." — [Haystack help: identify bottlenecks](https://help.usehaystack.io/guides/identify-bottlenecks)
- Hasura case study: average PR open time was 171.3 hours in 2022. The team then adopted Haystack's daily Slack reports for waiting, stale and large PRs. — [Hasura blog](https://hasura.io/blog/improving-hasuras-internal-pr-review-process)
- Recent listings reposition Haystack toward triaging AI-generated PR volume. Dates are unconfirmed. — [Product Hunt: Haystack](https://www.producthunt.com/p/haystack-editor/haystack-8)

**Jellyfish**
- Framed as an executive and finance tool: it maps effort to initiatives and supports R&D capitalization reporting. A comparison says it is "not a developer-facing tool," with limited direct value for developers. — [getglueapp comparison](https://getglueapp.com/blog/linearb-vs-jellyfish-vs-swarmia); [wetheflywheel comparison](https://wetheflywheel.com/en/comparisons/linearb-vs-jellyfish-vs-swarmia/)

**DX (getdx)**
- Survey-plus-system-data platform built on the DX Core 4 (see section 2). DX itself says PR throughput is "incredibly poor as a measure of individual productivity." — [DX: Measuring developer productivity with the DX Core 4](https://getdx.com/research/measuring-developer-productivity-with-the-dx-core-4/); [DX docs: Core 4 guide](https://docs.getdx.com/dx-core-4/)

**GitLab native features**
- **Value Stream Analytics** (Free, Premium, Ultimate). Stages are defined by start and end events, and only items that reached their end event count toward stage time. — [GitLab docs: VSA](https://docs.gitlab.com/user/group/value_stream_analytics)
- **Merge Request Analytics** (Premium and Ultimate, Reporter role or higher). Shows MRs merged per month and "Mean time to merge" (creation to merge, excluding closed or unmerged MRs). — [GitLab docs: MR analytics](https://docs.gitlab.com/user/analytics/merge_request_analytics)
- **Merge request homepage.** Lists MRs where you are author, assignee or reviewer, with a "Review requested" status for reviews you haven't started. This is a native "review inbox." — [GitLab docs: MR homepage](https://docs.gitlab.com/user/project/merge_requests/homepage/); [GitLab docs: MR reviews](https://docs.gitlab.com/user/project/merge_requests/reviews/)
- **Recommend Reviewers Flow** (GitLab Duo Agent Platform, GA in 19.5, announced Oct 2026). Runs when an MR is created. Recommends a single reviewer based on workload, time zone, availability and expertise (from approval rules and CODEOWNERS), explains its choice, and allows one-click assignment. Requires Premium or Ultimate and GitLab Credits. — [GitLab blog: Recommend Reviewers flow](https://about.gitlab.com/blog/recommend-reviewers-flow/)
- **Automatic reviewer assignment.** Strategies include assigning all matching Code Owners, or a Duo strategy that assigns the minimum number of reviewers needed to satisfy approval rules and adds an explanatory note. Docs conflict on maturity: one page says feature-flagged and not production-ready, another says GA in 19.1. The legacy ML "Suggested Reviewers" is off by default. — [GitLab docs: Automatic reviewer assignment](https://docs.gitlab.com/user/project/merge_requests/reviews/automatic_reviewer_assignment/)
- **Merge trains.** Queue MRs so each one is tested against the combined changes of every MR ahead of it. Requires merged-results pipelines and the Maintainer role, and has its own "Merge trains" view in the MR list. — [GitLab docs: Merge trains](https://docs.gitlab.com/ci/pipelines/merge_trains/)

### Inferences
- No product combines all of the following for GitLab: a personal inbox ranked by wait time, SLA timers with an escalation ladder, team working agreements, and team-level analytics. Swarmia and Graphite have the strongest UX but are GitHub-centric. Swarmia's GitLab support was not confirmed in the pages I read. LinearB supports GitLab but carries a surveillance reputation. This is a real gap for an internal tool.
- Features users repeatedly praise:
  - Notifications that update in place (Swarmia's strike-through).
  - Context on the nudge itself: estimated review time, size, CI status.
  - Team-chosen targets rather than imposed ones.
  - One-click actions for tiny PRs.
- Patterns criticized or risky: manager-only reports, per-person throughput views, and per-PR channels (Axolo), which can multiply chat noise.
- GitLab is commoditizing reviewer recommendation (Duo flow, 19.5). An internal app probably shouldn't build its own recommender. It can consume GitLab's, or use simple load-balancing rules.

### Gaps
- I found no reliable, independent user-sentiment data (Reddit or HN threads) for LinearB, Swarmia or Jellyfish. The cited sentiment comes from competitor-written comparisons.
- Sleuth: no current information found. Sleuth was historically a DORA and deploy-tracking tool; its 2025–2026 status is unverified.
- DX product UX (inbox and nudges): not researched in depth. DX is primarily survey and analytics.
- Swarmia GitLab support and current pricing: not verified.
- Whether GitLab merge trains are Premium-only, and the exact current maturity label, were not confirmed in what I read. The search summary mentioned "experimental," which may refer to a sub-feature.

## 2. Metrics: definitions, benchmarks, and how review metrics fit DORA, SPACE and DX Core 4

### Takeaway
The standard review-latency decomposition is cycle time = coding, then pickup, then review, then merge or deploy. Pickup time (PR opened or ready, to first review action) and review time are the stages teams can act on most directly. LinearB's 2026 benchmarks, which are vendor-sourced, put "elite" at under 1 hour pickup and under 3 hours review at P75, and PR size under 100 lines. Meta chose P75 Time-In-Review as its north-star metric because the slowest quarter of diffs drives dissatisfaction. Frameworks (DORA, SPACE, DX Core 4) treat review speed as an input to delivery performance and warn against using any single metric alone or at individual level.

### Cited Findings

**LinearB 2026 Software Engineering Benchmarks**: vendor-sourced
- Dataset: 8,109,244 PRs, 4,813 teams, 163,820 contributors, 42 countries; fifth annual edition. Time metrics and PR size are reported at the 75th percentile. — [LinearB 2026 benchmarks](https://linearb.io/library/engineering-benchmarks-and-research)
- Delivery metrics, P75:

| Metric | Elite | Good | Fair | Needs improvement |
|---|---|---|---|---|
| Pickup time | <1h | 1–4h | 5–16h | >16h |
| Review time | <3h | 3–14h | 15–24h | >24h |
| Approve time | <10h | 10–22h | 23–42h | >42h |
| Merge time | <1h | 1–3h | 4–16h | >16h |
| Coding time | <54min | 54min–4h | 5–23h | >23h |
| Deploy time | <16h | 16–106h | 107–277h | >277h |
| Cycle time | <25h (enterprise <27h) | 25–72h | 73–161h | >161h |
| PR size (lines) | <100 | 100–155 | 156–228 | >228 |
| Merge frequency (per dev/week) | >2.0 | 2–1.2 | 1.2–0.66 | <0.66 |
| PR maturity | >89% | — | — | <77% |

  — [LinearB 2026 benchmarks](https://linearb.io/library/engineering-benchmarks-and-research)
- Single-band rate metrics: Rework rate elite <3% (needs improvement >8%), Refactor rate elite <11%, Change failure rate elite <1% (needs improvement >17%). — [LinearB 2026 benchmarks](https://linearb.io/library/engineering-benchmarks-and-research)
- AI and agentic PRs (correlational, vendor data):

| PR type | Median size | P75 size | P75 pickup |
|---|---|---|---|
| Agentic | 89 lines | 293 lines | 17.6h |
| AI-assisted | 96 lines | 408 lines | 8.3h |
| Unassisted | 26 lines | 157 lines | 3.4h |

  - Acceptance (merged within 30 days): manual 84.4% vs AI 32.7%.
  - AI PRs are about 2.6x larger at P75.
  - AI-assisted PRs clear review faster (3.2h vs 4.2h), an "inversion" in which the largest changes get the least review time.

  — [LinearB 2026 benchmarks](https://linearb.io/library/engineering-benchmarks-and-research)
- **Conflict:** an older LinearB metrics guide labelled "2025 Software Engineering Benchmarks" lists elite pickup under about 7–8 hours and elite cycle time under 26 hours. That differs sharply from the 2026 report's under-1-hour pickup, possibly because of methodology changes. Cite the year when quoting thresholds. — [LinearB metrics guide](https://linearb.io/blog/software-development-metrics-guide); compare [LinearB 2026 benchmarks](https://linearb.io/library/engineering-benchmarks-and-research)

**Academic and industry baselines**
- Google, from "Modern Code Review: A Case Study at Google" (ICSE-SEIP 2018), via secondary summaries:
  - Median wait for initial feedback: under 1 hour for small changes, about 5 hours for very large ones.
  - Overall median review latency: under 4 hours.
  - Median change: about 24 lines.
  - Comparison figures cited: Microsoft about 24h median time to approval, AMD 17.5h.
  — [Google Research: Modern Code Review](https://research.google/pubs/modern-code-review-a-case-study-at-google/); [Michaela Greiler summary](https://www.michaelagreiler.com/code-reviews/)
- Meta "Time In Review": time a diff waits on reviewer action, summed across all review cycles, excluding time the author is working on it.
  - In early 2021, P50 was only a few hours, but P75 took up to a day longer.
  - A company survey found satisfaction fell as the slowest 25% of a person's diffs took longer, so P75 Time In Review became the north-star metric.
  - Guardrail: "Eyeball Time," total time reviewers spend looking at a diff, to catch rubber-stamping.
  — [Meta Engineering blog, Nov 2022](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/)

**Frameworks**
- **DORA 2023:** "Speeding up code reviews is one of the most effective paths to improving software delivery performance. Teams with faster code reviews have 50% higher software delivery performance." The report caveats that fast reviews won't help if the constraint is elsewhere. The four DORA metrics are deployment frequency, change lead time, change failure rate, and failed deployment recovery time. The 50% figure is a survey-based association. — [DORA 2023 report PDF](https://dora.dev/research/2023/dora-report/2023-dora-accelerate-state-of-devops-report.pdf)
- **SPACE (Forsgren, Storey et al., 2021)** has five dimensions: Satisfaction and well-being, Performance, Activity, Communication and collaboration, Efficiency and flow. It argues productivity can only be understood through "a constellation of metrics in tension" and recommends at least three dimensions. Code review sits under collaboration: cross-team reviews show team boundaries, and review counts are "activity" measures that shouldn't be equated with productivity. — [ACM Queue: The SPACE of Developer Productivity](https://queue.acm.org/detail.cfm?id=3454124); [GitHub blog](https://github.blog/news-insights/research/measuring-enterprise-developer-productivity/); [InfoQ](https://www.infoq.com/news/2021/03/space-developer-productivity)
- **DX Core 4** has four dimensions:
  - Speed: PR throughput, meaning PRs merged per engineer per week (bots excluded, normalized per contributor), or the complexity-weighted "TrueThroughput."
  - Effectiveness: Developer Experience Index, 14 Likert survey items.
  - Quality: change failure rate.
  - Impact: percentage of time spent on new capabilities.

  DX warns that speed metrics "used in isolation often incite fear and counterproductive behaviors" and that PR throughput is a poor measure of individual productivity. — [DX docs: Core 4 guide](https://docs.getdx.com/dx-core-4/); [DX research](https://getdx.com/research/measuring-developer-productivity-with-the-dx-core-4/); [Abi Noda newsletter](https://newsletter.getdx.com/p/introducing-the-dx-core-4)
- DX Core 4 is described as formalizing "oppositional metrics," where gaming one visibly degrades another. — [CodePulse: Goodhart's law guide](https://codepulsehq.com/guides/goodharts-law-engineering-metrics) (vendor blog)

**GitLab's native metric definitions**
- Mean time to merge = MR created to merged, a mean rather than a percentile. — [GitLab docs: MR analytics](https://docs.gitlab.com/user/analytics/merge_request_analytics)
- Lead time for changes = median time from MR merged to deployed to production. — [GitLab VSA docs (15.8 archive)](https://archives.docs.gitlab.com/15.8/ee/user/analytics/value_stream_analytics.html)

### Inferences
- Recommended metric set for the app: pickup time (ready or review-requested, to first reviewer action), Time In Review in Meta's sense (summed reviewer-wait across cycles, which handles re-requests), time to approval, approval-to-merge, cycle time, PR size, number of review rounds as a rework proxy, review load per reviewer (open requests and reviews per week), and SLA attainment %. Report P50 and P75, not means; GitLab's native metric is a mean, which is a gap the app can fill.
- Measure pickup from when the MR leaves draft, or from review request, rather than from creation. Otherwise draft time inflates pickup.
- Given LinearB's agentic-PR data (pickup about 5x slower, acceptance less than half), track AI-generated MRs as a separate segment. This is directly relevant to an "agentic teams" context.
- Pair every speed metric with a guardrail: review depth (comments per 100 lines, time-on-diff if available), post-merge reverts or incidents, and DXI-style satisfaction surveys.

### Gaps
- I didn't verify the exact definitions LinearB uses for "pickup" vs "approve" vs "review" time. From the table, Approve time is a separate stage, but its boundaries weren't detailed on the page.
- I found no independent, non-vendor benchmark dataset at LinearB's scale. Google and Meta figures are from 2018–2022.
- Review depth and comment-density benchmarks: no reliable source found.

## 3. UX patterns that demonstrably work

### Takeaway
The strongest experimental evidence comes from Meta, which ran a large A/B test of three interventions:
- Nudging stale diffs (no action for 24 hours) cut Time In Review by about 7%.
- A "next reviewable diff" flow raised review actions by 17%.
- A better reviewer recommender helped modestly.

Vendor evidence (Swarmia) supports team working agreements plus targeted chat notifications. Converging good practices:
- A personal inbox sorted by wait time.
- Nudges timed to reviewer workday and CI-green state.
- In-place message updates rather than new pings.
- Daily team digests for the aggregate view.
- SLA-based escalation to alternate reviewers.

### Cited Findings
- **Meta NudgeBot:**
  - Design: a diff with no action for 24 hours counts as "stale" (roughly the slowest 25% of diffs), and the bot pings the reviewers most likely to act.
  - Results: average Time In Review fell 7% (weekend-adjusted), and diffs waiting more than 3 days fell 12%.
  - Rollout: all Meta developers; a later paper says over 30k.
  — [Meta Engineering blog](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/); [arXiv 2312.17169](https://arxiv.org/html/2312.17169v2)
- DX's summary of the same experiment reports a 6.8% reduction (p=0.049) over 28 days, with about 15k developers in test and 16k in control and no significant guardrail regressions. Its survey found reviews start to "feel slow" after about 24 hours. Day of week was the strongest predictor of review time, which motivates nudging early in the workday and nudging Friday diffs sooner. — [DX newsletter: Accelerating code reviews with nudges](https://newsletter.getdx.com/p/accelerating-code-reviews-with-nudges)
- **Meta "Next Reviewable Diff"**, which surfaces the next diff to review right after a review is finished: +17% review actions per day, and engineers using it perform 44% more review actions than average. — [Meta Engineering blog](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/)
- **Meta reviewer recommender:** top-3 accuracy rose from under 60% to nearly 75%, with +1.5% of diffs reviewed within 24 hours. Recommenders that also account for workload and "bystanders" are studied in [arXiv 2312.17169](https://arxiv.org/html/2312.17169v2). — [Meta Engineering blog](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/)
- **Personal inbox:** Graphite's email-like inbox has default sections plus custom, shareable filtered sections, and each row shows CI, conflicts and approval state. GitLab's MR homepage groups by "Review requested" and similar statuses. — [Graphite docs](https://graphite.com/docs/customize-pr-inbox); [GitLab docs: MR homepage](https://docs.gitlab.com/user/project/merge_requests/homepage/)
- **Notification timing and noise control** (Swarmia): notify after CI passes, on review request, or when a reviewed PR is updated. Strike through the original message on completion instead of sending a new one. Pair with a daily team digest. — [Swarmia: Improve pull request flow](https://help.swarmia.com/use-cases/improve-pull-request-flow); [Swarmia help](https://help.swarmia.com/review-code-faster)
- **Digest filters** (GitHub scheduled reminders): minimum age, minimum staleness, ignore drafts, ignore approved, required and ignored labels, a cap of 20 oldest PRs per repo, and optional real-time alerts per user. — [GitHub docs](https://docs.github.com/en/organizations/managing-organization-settings/managing-scheduled-reminders-for-your-organization)
- **Escalation ladder** (Aviator FlexReview): a per-team review SLO; on breach, auto-assign an alternate reviewer; the dashboard shows the share of PRs within SLO. Assignment modes are expert, on-call rotation and load-balance. — [Aviator docs: SLO management](https://docs.aviator.co/flexreview/concepts/slo-management); [aviator.co/flexreview](https://aviator.co/flexreview)
- **Context in the nudge** (LinearB): showing estimated review time helps reviewers slot in short reviews; tiny PRs can be approved from chat. Vendor claim. — [LinearB blog](https://linearb.io/blog/why-estimated-review-time-improves-pull-requests-and-reduces-cycle-time)
- **Working agreements** (Swarmia): team-chosen targets (for example, review within 24h, limit WIP), with exceptions surfaced and discussed in retros rather than punished. — [Swarmia: Working agreements](https://www.swarmia.com/product/working-agreements/); [Swarmia blog: working agreements](https://www.swarmia.com/blog/agile-team-working-agreements/)
- **Team-level vs individual:** Swarmia is perceived well because it defaults to team metrics and keeps individual data private. Aggregate metrics plus team-set agreements are described as "visibility," not "surveillance." — [Exceeds AI comparison](https://blog.exceeds.ai/dx-linearb-swarmia-getdx-comparison/); [CodePulse](https://codepulsehq.com/guides/goodharts-law-engineering-metrics)

### Inferences
- Suggested escalation ladder, based on Meta's 24h staleness finding and Aviator's SLO model:
  1. At review request: a DM with size, estimated time and CI state, sent only after CI is green and the MR is non-draft.
  2. At about 50–75% of SLA: an inbox highlight, with no ping.
  3. At SLA breach: one nudge to the reviewer, timed to the start of their workday.
  4. At breach + X: an offer to reassign to an alternate (load-balanced), or a post in the team channel.
  5. The daily digest lists all breaches.

  Account for weekends and time zones (Meta's weekend adjustment; GitLab's Duo flow uses time zone).
- A "next MR to review" call to action after each completed review is cheap to build and has the largest measured effect at Meta (+17%).
- Prefer editing or striking through existing chat messages over posting new ones, so the noise budget stays flat.

### Gaps
- I found no rigorous, independent study comparing digest-only vs real-time notification strategies. The evidence is vendor practice and the Meta nudge experiment.
- I found no published evidence that individual leaderboards improve review latency. The sources only argue against them.

## 4. Pitfalls: Goodhart's law, leaderboards and surveillance, notification fatigue, rubber-stamping

### Takeaway
Every source warns that review-speed targets, when made into goals or shown per individual, get gamed. The most common forms are rubber-stamp approvals and drive-by "LGTM" first comments that reset the pickup clock. Individual leaderboards visible to management are widely cited as a red flag that erodes trust. The documented mitigations:
- Paired or "oppositional" guardrail metrics, such as Meta's Eyeball Time and DX's speed-plus-quality pairing.
- Team-level reporting and team-chosen targets.
- Restrained, well-timed nudges.

### Cited Findings
- DORA lists "setting metrics as a goal" first among its common pitfalls, and the DORA 2023 report coverage warns against metrics misuse. — [TechTarget on DORA report](https://www.techtarget.com/it-infrastructure/news/366555052/Googles-DORA-DevOps-report-warns-against-metrics-misuse); [Medium: leader's guide](https://medium.com/@justhamade/beyond-the-hype-a-leaders-guide-to-software-development-metrics-in-the-age-of-ai-129cd6d2fa7b)
- Speed metrics alone reward rubber-stamp approvals: "an approval with no review behind it looks great on a speed chart." A time-to-first-review target can produce quick comments that say nothing. Pair every speed number with a depth or outcome number. — [cubic.dev: code review metrics](https://www.cubic.dev/blog/code-review-metrics) (vendor blog)
- Meta tracked Eyeball Time specifically as a guardrail against rubber-stamping while optimizing Time In Review. — [Meta Engineering blog](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/)
- Individual leaderboards visible to management are a red flag. "Imposed metrics feel like surveillance; chosen metrics feel like tools." — [CodePulse: Goodhart's law guide](https://codepulsehq.com/guides/goodharts-law-engineering-metrics) (vendor blog)
- When engineers perceive metrics as surveillance, code review becomes rubber-stamping because reviewers also optimize for the metrics. — [Keypup: Goodhart's law in action](https://www.keypup.io/blog/goodharts-law-in-action-why-your-dev-metrics-are-being-gamed-and-how-to-fix-it/) (vendor blog)
- DX: speed and throughput metrics in isolation "incite fear and counterproductive behaviors," and PR throughput is "incredibly poor as a measure of individual productivity." — [DX docs: Core 4](https://docs.getdx.com/dx-core-4/)
- SPACE warns against equating activity (such as review counts) with productivity and recommends metrics "in tension." — [ACM Queue: SPACE](https://queue.acm.org/detail.cfm?id=3454124)
- LinearB's 2026 data shows an "inversion": larger AI PRs receive less review time. This is a rubber-stamp risk growing with agentic PR volume. — [LinearB 2026 benchmarks](https://linearb.io/library/engineering-benchmarks-and-research)
- Surveillance perception: LinearB is most often associated with it, through manager-only reports and per-person tracking. — [Exceeds AI comparison](https://blog.exceeds.ai/dx-linearb-swarmia-getdx-comparison/) (competitor-authored)
- Notification fatigue signals:
  - Swarmia strikes through messages to avoid redundant notifications.
  - One comparison flags Swarmia's Slack nudges as potentially noisy.
  - GitHub caps reminders (20 PRs per repo, 5 repos) and offers minimum-age and staleness filters.
  - Axolo users praised fewer missed notifications but hit a DST timing bug.

  — [Swarmia](https://help.swarmia.com/use-cases/improve-pull-request-flow); [Exceeds AI](https://blog.exceeds.ai/dx-linearb-swarmia-getdx-comparison/); [GitHub docs](https://docs.github.com/en/organizations/managing-organization-settings/managing-scheduled-reminders-for-your-organization); [G2: Axolo](https://www.g2.com/products/axolo)
- Meta's nudge experiment found no significant guardrail regressions with a 24h staleness threshold, which suggests nudges limited to genuinely stale items don't cause measurable harm. — [DX newsletter](https://newsletter.getdx.com/p/accelerating-code-reviews-with-nudges)

### Inferences
- Design rules for the app:
  - Show individual data only to the individual. Show managers team aggregates and distributions.
  - Show review-load distribution as a fairness view ("who is overloaded"), not a ranking.
  - Never rank people by speed.
  - Start pickup time at the first substantive action (a comment on code, a review submission or an approval) and flag approvals with zero comments on large MRs.
  - Rate-limit pings per person per day, respect working hours and time zones, and aggregate into digests by default.
- Track rubber-stamp proxies at team level: approvals on MRs over N lines with zero comments and very short open-to-approve time, plus post-merge revert or hotfix rate.

### Gaps
- Most pitfall sources are vendor blogs. I found no peer-reviewed study quantifying the harm of review leaderboards specifically.
- I found no quantitative data on notification-fatigue thresholds (pings per day) for developer chat tools.

## 5. GitLab API and webhook capabilities relevant to building the tool

### Takeaway
GitLab webhooks give enough signal to build a real-time review tracker:
- MR events with `open`, `update`, `approval`, `approved`, `unapproval`, `unapproved`, `merge` and `close` actions.
- Per-reviewer states (unreviewed, review_started, reviewed, requested_changes, approved, unapproved) and re-request flags in `changes.reviewers`.
- Note (comment) hooks and pipeline hooks.

The REST API supports reviewer-scoped queries (`scope=reviews_for_me`, `reviewer_username`) and `detailed_merge_status`. It also exposes approvals, discussions, resource state events and merge-train endpoints for backfill. There are several known quirks around approval-reset events and timestamps.

### Cited Findings
- **MR webhook triggers:** created, updated, approved (by all required approvers), unapproved, merged, closed; individual approvals added or removed; reviewer re-requests; auto-merge set or cancelled; commits pushed; all threads resolved. "Merge request events can be triggered even if the `changes` field is empty." — [GitLab docs: Webhook events](https://docs.gitlab.com/user/project/integrations/webhook_events/)
- **`object_attributes.action` values:** `open`, `close`, `reopen`, `update`, `approval`, `approved`, `unapproval`, `unapproved`, `merge`.
  - `approval` and `unapproval` mean an individual approval was added or removed.
  - `approved` and `unapproved` mean the overall approval status changed.
  — [GitLab docs: Webhook events](https://docs.gitlab.com/user/project/integrations/webhook_events/); [GitLab MR !200263](https://gitlab.com/gitlab-org/gitlab/-/merge_requests/200263)
- **Payload fields:**
  - Top level: `user`, `project`, `object_attributes`, `changes`, `assignees`, `reviewers`, `labels`.
  - `object_attributes`: `draft`, `detailed_merge_status`, `reviewer_ids`, `assignee_ids`, `merged_at`, `actioned_at`, `file_count`, `last_commit`, `approval_rules` (EE).
  - `oldrev` appears only on updates with real code changes, which is useful for detecting new revisions and review rounds.
  - `added_lines`, `deleted_lines` and `changed_lines` are null until merge. Size must come from the API before merge.
  - `changes` contains `{previous, current}` for `draft`, `labels`, `reviewers`, `reviewer_ids`, `title`, `assignees`, and others.
  — [GitLab docs: Webhook events](https://docs.gitlab.com/user/project/integrations/webhook_events/)
- **Reviewer state in webhooks:** each reviewer has `state` ∈ {`unreviewed`, `review_started`, `reviewed`, `requested_changes`, `approved`, `unapproved`}.
  - A re-request fires `action: "update"` with `changes.reviewers` (before and after arrays) and `re_requested: true` on that reviewer.
  - "Submit review" (added in 19.3) also fires `update`, with the state transition in `changes.reviewers`.
  - Review-state changes are visible only inside `changes.reviewers`.
  — [GitLab docs: Webhook events](https://docs.gitlab.com/user/project/integrations/webhook_events/)
- **System approval resets:** fire only for push-triggered resets, with `system: true` and `system_action` ∈ {`approvals_reset_on_push`, `code_owner_approvals_reset_on_push`}. "Other approval resets send no webhook." — [GitLab docs: Webhook events](https://docs.gitlab.com/user/project/integrations/webhook_events/); [GitLab issue #553070](https://gitlab.com/gitlab-org/gitlab/-/work_items/553070)
- **Known bugs:**
  - Issue #558252: CE/EE discrepancy where `unapproved` is sent instead of `unapproval`; fix status unconfirmed. — [GitLab issue #558252](https://gitlab.com/gitlab-org/gitlab/-/issues/558252)
  - Issue #414759: the `approved` event's `updated_at` predates the approval. Use receipt time or `actioned_at`. — [GitLab issue #414759](https://gitlab.com/gitlab-org/gitlab/-/issues/414759)
- **Note (comment) hooks:** `X-Gitlab-Event: Note Hook`, action `create` or `update`, `noteable_type: MergeRequest`, and fields such as `note`, `internal` and `line_code` (to detect inline vs general comments). Includes an embedded `merge_request` object. Emoji hooks fire when a reaction is added or removed. — [GitLab docs: Webhook events](https://docs.gitlab.com/user/project/integrations/webhook_events/)
- **Pipeline hooks:** fire on status change and include `merge_request`, `status`, `detailed_status`, `builds[]` (with `exit_code` from 19.6), and more. Useful for "notify only when CI is green." — [GitLab docs: Webhook events](https://docs.gitlab.com/user/project/integrations/webhook_events/)
- **System hooks** (instance level) cover MR create, update, merge and close but don't document approval actions. — [GitLab docs: System hooks](https://docs.gitlab.com/administration/system_hooks/)
- **REST MR API:**
  - Filters: `scope=reviews_for_me`, `reviewer_id` or `reviewer_username` (with `None` and `Any`), `approved_by_ids[]` or `approved_by_usernames[]`, `approver_ids[]` (Premium and Ultimate), `draft`, and `not[reviewer_*]`.
  - Response fields: `detailed_merge_status` (recommended over the deprecated `merge_status`), `has_conflicts`, `blocking_discussions_resolved`, `user_notes_count`, `created_at`, `merged_at`, `prepared_at`, `merge_after` (17.8+), `merge_user`, `changes_count` (a string capped at "1000+", populated asynchronously), `diff_refs`, `time_stats`.
  - In the REST list response, `reviewers[].state` is the account state (active or blocked), not the review state.
  - Related endpoints: approvals and approval rules, discussions, notes, merge trains, resource state events.
  — [GitLab docs: Merge requests API](https://docs.gitlab.com/api/merge_requests/)
- **Merge trains:** require merged-results pipelines. Each MR is tested against the combined changes ahead of it. — [GitLab docs: Merge trains](https://docs.gitlab.com/ci/pipelines/merge_trains/)

### Inferences
- **Architecture:** use group- or project-level webhooks (MR, Note, Pipeline, Emoji) as the real-time event stream, and periodic REST reconciliation for missed events, backfill and approval resets that send no webhook. Persist an event log per MR so you can compute pickup, Time In Review (sum of waiting-on-reviewer intervals across re-requests), review rounds (count of `oldrev` pushes after the first review) and approval-to-merge.
- The webhook reviewer `state` plus `re_requested` lets the app model "ball in whose court" without heuristics: requested_changes and an author push, then a re-request, returns the ball to the reviewer.
- Pull MR size from the API (the changes or diffs endpoints) before merge, because webhook line counts are null until merge and `changes_count` is capped.
- Because system resets other than push-triggered ones aren't webhooked, and approval timestamps are buggy, use webhook receipt time and reconcile with the approvals API.

### Gaps
- I didn't fully read the approvals API, merge trains API, resource state events, or a dedicated per-reviewer review-state REST endpoint. The fetched MR API excerpt was truncated. Verify whether a REST endpoint exposes the per-reviewer review state that webhooks show.
- GitLab API rate limits for webhook-driven apps on GitLab.com vs self-managed were not researched.
- I didn't confirm whether GitLab offers native "busy" or out-of-office status via API that a recommender could use. GitLab's Duo flow mentions "availability" without detailing the source.
