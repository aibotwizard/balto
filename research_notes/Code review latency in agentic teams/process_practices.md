# Team process and organizational practices that reduce code review blocking

Scope note: These notes cover process and org practices, not review tooling UX. Context: a small team of principal engineers and architects doing AI-assisted and agentic development with small GitLab MRs. Review latency ranges from minutes to days, and MRs posted in chat have no accountable reviewer. Research date: 2026-11-22. Vendor-sourced numbers are flagged as such.

## 1. Review SLAs/SLOs for first response, and how teams enforce them

### Takeaway
The canonical targets are "one business day max to first response" (Google) and "< 2 business days" (GitLab), plus an obligation to *acknowledge or hand off* early if you can't meet it. Enforcement in mature orgs comes from measuring wait time (Meta's P75 Time In Review), automated nudges for overdue reviews (Meta NudgeBot, Microsoft Nudge), and an explicit author right to reassign on breach. It does not come from shaming. Fast *first response* matters more than fast *completion*.

### Cited Findings
- Google eng-practices: "One business day is the maximum time it should take to respond to a code review request." If you're not in a focused task, review "shortly after it comes in." If you are, don't interrupt yourself; wait for a natural break (after the task, lunch, or a meeting). — [Google eng-practices: Speed of Code Reviews](https://google.github.io/eng-practices/review/reviewer/speed.html)
- Google: "It's even more important for the individual responses to come quickly than it is for the whole process to happen rapidly." If too busy, send a quick reply with a timeline, suggest other reviewers, or give initial broad comments. Also "Most complaints about the code review process are actually resolved by making the process faster." — [Google eng-practices](https://google.github.io/eng-practices/review/reviewer/speed.html)
- Google "LGTM with comments": approve with unresolved comments when the reviewer trusts the author to address them, or when the comments are optional or minor. This removes a round-trip. — [Google eng-practices](https://google.github.io/eng-practices/review/reviewer/speed.html)
- Google empirical baseline (Sadowski et al., ICSE-SEIP 2018; 9M reviewed changes):
  - median overall review latency is under 4 hours
  - small changes get initial feedback in under ~1 hour
  - very large changes take ~5 hours
  - median of 1 approver
  - median change size is ~24 lines
  - These figures come via secondary slides and summaries; the primary paper is the authority. — [research.google pub](https://research.google/pubs/modern-code-review-a-case-study-at-google/); [UWaterloo summary slides](https://plg.uwaterloo.ca/~migod/846/current/summaries/10-Youssef-GoogleCodeReview-slides.pdf)
- GitLab handbook formal SLO:
  - "Review-response SLO = (time when review is provided) - (time MR is assigned to reviewer)", with "< 2 business days" for team-member MRs.
  - If you can't meet it, tell the author "no later than 36 hours after first receiving the review request", help find another reviewer, and "Remove yourself as a reviewer."
  - "When a merge request author has been blocked for longer than the Review-response SLO, they are free to remind the reviewer through Slack or add another reviewer."
  - Reviewers "are expected to review merge requests in a timely manner, even when this may negatively impact their other tasks and priorities." (Page last modified Oct 30, 2026.) — [GitLab Handbook: Code Review Guidelines](https://handbook.gitlab.com/handbook/engineering/workflow/code-review/)
- Meta made P75 Time In Review its "north star" metric for code review.
  - Time In Review counts only time spent waiting on reviewer action.
  - Medians were a few hours, but the slowest 25% took up to a day longer.
  - A company survey found engineers' dissatisfaction correlated with their slowest-25% diffs.
  - Guardrail metric: "Eyeball Time" (reviewer time spent per diff), used to detect rubber-stamping. — [Meta Engineering blog, Nov 2022](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/)
- Meta Stale Diff NudgeBot pings the reviewers most likely to act on long-waiting diffs.
  - Average Time In Review dropped 7% (weekend-adjusted).
  - The share of diffs waiting more than 3 days dropped 12%. — [Meta Engineering blog](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/)
- Meta's FSE 2022 industry paper says Time in Review "cannot be accurately modelled," so a nudging *threshold* is used rather than a predictive model. NudgeBot was rolled out to more than 30k developers. — [FSE 2022 industry paper listing](https://2022.esec-fse.org/details/fse-2022-industry/7/Understanding-Why-We-Cannot-Model-How-Long-a-Code-Review-Will-Take-An-Industrial-Cas)
- Microsoft Nudge (Maddila et al., ACM TOSEM 2022):
  - How it works: predicts the expected completion time, filters out PRs with ongoing activity, identifies the blocking actor (author or reviewer), and nudges that actor.
  - Results: 60% reduction in resolution time for 8,500 nudged PRs vs. un-nudged overdue PRs across 147 repos.
  - Developers rated 73% of notifications as positive.
  - At scale: 210k notifications per year across 8,000 repos. — [arXiv 2011.12468](https://arxiv.org/pdf/2011.12468)
- DORA metrics guidance on change approval suggests tracking:
  - "time changes spend waiting for external or local approvals"
  - team confidence about getting changes approved in a timely way and knowing the steps from submitted to accepted — [DORA: Streamlining change approval](https://dora.dev/capabilities/streamlining-change-approval/)

### Inferences
- Targets of 4h and same-day are common in practitioner discussion. The authoritative published SLOs I found are looser, though: Google at 1 business day and GitLab at 2 business days. For a small co-located team shipping many small agent-generated MRs, a tighter internal target (e.g., first response within 4 working hours, completion same day) is reasonable. But treat it as a team agreement, not an industry standard.
- Make "first response" the SLO, not "approval." Allowed first responses should include "LGTM", "LGTM with comments", "can't do it — reassigned to X", and "split this". This copies Google's and GitLab's acknowledge-or-handoff rules.
- Measure wait-on-reviewer time at P75/P90, not the mean (Meta's finding). Pair it with a rubber-stamp guardrail.

### Gaps
- I found no primary source for a widely cited "4-hour" first-response SLA at a named company. It appears in vendor blogs and practitioner lore only.
- No source compared SLO enforcement styles (dashboards vs. nudges vs. manager escalation) head-to-head.

## 2. Reviewer assignment: CODEOWNERS, roulette/round-robin/load-balance, rotations, single accountable reviewer vs. group

### Takeaway
Assigning a *specific individual* beats assigning a group or posting in chat; Meta measured an 11.6% Time-in-Review reduction just from picking one person when only a team was assigned. Mature orgs combine three pieces:
- ownership rules (CODEOWNERS) for *who must approve*
- automated individual assignment that respects availability and capacity (GitLab reviewer roulette, GitHub load-balance) for *who reviews now*
- an explicit author-side right to reassign

### Cited Findings
- Bystander effect evidence (Meta, arXiv 2312.17169):
  - Setup: for diffs with only a team assigned, one of the top-3 recommended reviewers was picked at random and assigned individually.
  - Result: Time In Review fell 11.6% (p≪0.01), with no significant change in reviewer time spent. Tested on 12.5k authors, Spring 2023, then rolled out to all team-only diffs. — [Improving Code Reviewer Recommendation: Accuracy, Latency, Workload, and Bystanders](https://arxiv.org/html/2312.17169v2)
- Same paper, workload balancing:
  - Re-ranking candidates by review time in the last 7 days cut top-1 reviewer workload by 18.06%.
  - Cost: ~5pp of recommendation accuracy, with no change in Time In Review. Rolled out to 100% of diffs.
  - Recommender v2: top-3 accuracy rose from 59% to 73%, and p90 latency went from 4.4s to 300ms. — [arXiv 2312.17169](https://arxiv.org/html/2312.17169v2)
- Meta blog version: the new recommender is aware of work hours and file ownership.
  - Diffs reviewed within 24h rose 1.5%.
  - "Next Reviewable Diff" (queueing the next diff for a reviewer) raised review actions per day 17%; users of it performed 44% more review actions. — [Meta Engineering blog](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/)
- GitLab reviewer roulette:
  - The Danger bot "picks a reviewer and maintainer for each codebase area your MR touches."
  - It skips people whose status contains OOO/PTO/Parental Leave/Conference, and people at review capacity (signalled by a number status emoji).
  - Reviewers handle the specifics; maintainers own overall codebase health.
  - The author is the DRI and "Stay[s] as the assignee throughout the review lifecycle."
  - Guidance: "Keep MRs small. Around 200 lines is a good target." — [GitLab docs: Code Review Guidelines](https://docs.gitlab.com/development/code_review/)
- GitLab's handbook says to "Enable Danger Review using simple_roulette within the project" to identify reviewers, including for smaller projects. A Review Workload Dashboard is used to find replacements. — [GitLab Handbook](https://handbook.gitlab.com/handbook/engineering/workflow/code-review/)
- GitHub team auto-assignment:
  - Round robin "chooses reviewers based on who's received the least recent review request."
  - Load balance "tries to ensure that each team member reviews an equal number of pull requests in any 30 day period," using outstanding reviews.
  - Members with "Busy" status are skipped. If everyone is busy, the request stays on the team.
  - You can "Never assign certain team members."
  - The team request is replaced by individuals, unless branch protection requires code-owner review. — [GitHub Docs: Managing code review settings for your team](https://docs.github.com/en/organizations/organizing-members-into-teams/managing-code-review-settings-for-your-team)
- Rotations in practice (practitioner sources, anecdotal):
  - Rust compiler: an opt-in general review rotation with auto-assignment; ~0.59 assigned reviews/day for one contributor, with clustering on busy days as the main pain point. — [Nicholas Nethercote, 2024](https://nnethercote.github.io/2024/03/05/code-review-in-the-rust-compiler.html)
  - Weekly primary + backup reviewer rotation: authors assign to those two; the author reports that it made review feel like shared responsibility. — [chrisltd blog, Aug 2025](https://chrisltd-site.netlify.app/blog/2025/08/sanely-handling-pr-reviews-with-a-rotation)
  - Atomic Object "review days" helped people plan around uneven load. The cost: context loss across handoffs and less cross-domain visibility. — [Atomic Object](https://spin.atomicobject.com/?p=3675147)
- Ona (formerly Gitpod) stopped global reviewer auto-assignment in the same period it introduced AI auto-approval of low-risk PRs. The article notes that its gains can't be attributed to auto-approval alone. — [Ona, Apr 2026](https://ona.com/stories/auto-approving-low-risk-prs)
- Anthropic's Claude Code team uses CODEOWNERS plus branch protection so that "auth, billing, CI and release workflows, and installers always need a person." Code owners write a `REVIEW.md` telling the AI reviewer what matters in their code. — [claude.dev blog, Oct 2026](https://claude.dev/blog/solving-code-review-at-anthropic/)

### Inferences
- "MRs posted in chat with no accountable reviewer" is exactly the team-only-assignment bystander condition that Meta measured. The lowest-cost fix: every MR gets exactly one named reviewer at creation, picked automatically by roulette or load-balance that respects availability. Chat becomes notification only, never assignment.
- Per the GitHub docs above, GitLab lacks native team round-robin/load-balance auto-assignment comparable to GitHub's. GitLab's own answer is Danger-based reviewer roulette, or CODEOWNERS approval rules with sections.
- In a small principal-level team, CODEOWNERS should be narrow (sensitive paths only). Broad CODEOWNERS on a small team recreates the group-assignment bystander problem and concentrates load.
- Use either a single reviewer-of-the-day/week or roulette, not both. A rotation gives predictability and a clear owner, which suits a team of ~3-8. Roulette scales better and spreads domain knowledge.

### Gaps
- I didn't verify GitLab's native "Reviewer assignment" or "suggested reviewers" (ML-based) feature status for 2026. Check GitLab docs for current Duo suggested-reviewers availability.
- No controlled study compares rotation vs. roulette for small teams.

## 3. Non-blocking / risk-based review models

### Takeaway
The trend in 2025-2026, accelerated by AI-generated volume, is **risk-tiered review**. An automated classifier (not the author) sets how many humans must look. Low-risk changes merge on green CI plus AI review, medium needs one human, and high or sensitive paths need two. Older non-blocking models still exist, but each has narrower uses:
- Ship/Show/Ask (2021) still frames the categories well.
- Pure post-merge review is uncommon.
- Pairing/mobbing remains the main way to replace review in trunk-based teams.
DORA's research backs peer review over heavyweight approval, and warns against treating all changes equally.

### Cited Findings
- **Ship/Show/Ask** (Rouan Wilsenach, martinfowler.com, 8 Sep 2021):
  - Ship = commit to mainline with no review (established patterns, unremarkable fixes, docs, changes made in response to feedback).
  - Show = open a PR and merge immediately, with review afterward. "you don't wait for anyone's feedback to proceed".
  - Ask = open a PR and wait (uncertain approach, new direction).
  - Rules: "Code review, or 'Approval', should not be a requirement for a Pull Request to be merged." Authors merge their own PRs and choose the category.
  - Prerequisites: strong CI/CD, feature toggles, and short-lived branches.
  - The article explicitly sets aside regulated industries that require approval for every change. — [martinfowler.com: Ship / Show / Ask](https://martinfowler.com/articles/ship-show-ask.html)
- **DORA** (2019 research and current capability page):
  - "change approvals are best implemented through peer review during the development process", supplemented by automation.
  - Heavyweight external approval has "a negative impact on software delivery performance," with no evidence it lowers change fail rates.
  - Pitfall: "Treating all changes equally."
  - Recommended metric: share of changes promoted without manual approval, broken down by risk. — [DORA: Streamlining change approval](https://dora.dev/capabilities/streamlining-change-approval/)
- **Anthropic Claude Code team, tiered review** (Osmani, Lunt, Wang; 15 Oct 2026):
  - Tiers:
    - Low: docs, copy, internal-only, additive behind a flag. No human required once AI review and security checks are green.
    - Medium: one person.
    - High, or a set of always-two paths: two people.
  - Classification:
    - "A classifier reads the change and picks its risk tier." "The change sets the tier, not the author."
    - A second classifier can escalate.
    - Owner-listed sensitive paths and any CI workflow file always need a person.
  - Approval rules:
    - Only trusted authors (mostly the owning team) get the lighter paths.
    - "An agent's approval never counts as a person's."
    - On agent-written PRs, "the person directing the agent counts as one of the required reviewers."
    - Approvals are per-commit.
  - Results:
    - Merged PRs more than doubled June to September, while the revert share "fell by more than 40 percent."
    - Mean review rounds to pass went from 2.08 to 1.32.
  - Goal: "most pull requests... merge with at most one human in the loop," tracking "how long a PR waits on a person."
  - No latency SLA is specified. — [claude.dev: How the Claude Code team does code review](https://claude.dev/blog/solving-code-review-at-anthropic/)
- **Ona AI auto-approval of low-risk PRs** (Apr 2026):
  - Low-risk criteria are objective and engineers cannot self-classify: <1,000 lines; no protobuf, DB migrations, infra/CI config, authn/authz, or audit-logging/monitoring changes.
  - An AI agent reviews every PR. A human always clicks merge.
  - Median time to first approval: 2h49m → 3.8 min. Median lead time: 4.1h → 1.1h (−74%). PRs merged per 4 weeks: 1,316 → 4,149.
  - Confounder: reviewer auto-assignment was changed at the same time. Vendor self-report. — [Ona](https://ona.com/stories/auto-approving-low-risk-prs)
- **Meta RADAR** (Risk Aware Diff Auto Review; arXiv May/June 2026):
  - Pipeline: eligibility gates + heuristics + ML Diff Risk Score + LLM review + deterministic validation, then the qualifying diff lands automatically.
  - Scale: >535K diffs reviewed, >331K landed.
  - Relaxing the risk threshold from the 25th to the 50th percentile raised the approve rate to 60.31%.
  - Outcomes: RADAR diffs reportedly have one-third the revert rate and one-fiftieth the incident rate of non-RADAR diffs. Median review wall time fell 35%.
  - Caveats: the revert and incident comparisons are confounded by selection, since RADAR only takes low-risk diffs. One reported figure ("over 330%" faster time to close) is mathematically suspect. — [arXiv 2605.30208](https://arxiv.org/abs/2605.30208)
- **Vendor auto-approve products**:
  - Greptile auto-approve requires a clean 5/5 review, a configurable max risk level, and exclusion filters. With no cap, the default ceiling is "Critical", so set a cap deliberately. — [Greptile docs](https://www.greptile.com/docs/code-review/auto-approve-prs)
  - LiveReview claims 30-50% of PRs are auto-approvable (vendor claim). — [DEV/LiveReview](https://dev.to/rijultp/introducing-livereview-auto-approve-30-50-of-your-low-risk-prs-safely-376g)
- A substack tier proposal: keep tier-0 auto-merge off for the first 60 days, and require two humans (one a code owner) for tier 2. — [Rick Hightower substack](https://rickhigh.substack.com/p/pr-approval-tiers-less-reviewer-fatigue)
- **Post-merge review** is generally described as less common than pre-merge review. It's framed as "monitoring rather than a gate," suited to high-trust teams with strong automation, and sometimes done on a sample of commits. — [Learn Agile Practices: Code review approaches for TBD](https://learnagilepractices.substack.com/p/code-review-approaches-for-trunk); [DEV: TBD with coding agents](https://dev.to/uss/trunk-based-development-with-coding-agents-what-replaces-code-review-agf). Both are practitioner sources; I found no usage data.
- **Pairing/mobbing as the review**: in trunk-based teams it's proposed as the primary four-eyes control, with the second engineer recorded on each commit via `Co-authored-by` trailers. See section 7. — [Andrea Laforgia, May 2026](https://a4al6a.substack.com/p/four-eyes-without-pull-requests)
- **Feature flags** as a non-blocking enabler: Ship/Show/Ask cites feature toggles as a prerequisite for keeping mainline releasable. Anthropic treats "additive changes behind a flag" as low-risk. — [martinfowler.com](https://martinfowler.com/articles/ship-show-ask.html); [claude.dev](https://claude.dev/blog/solving-code-review-at-anthropic/)
- **AI-era pressure**: telemetry from >10k developers (Faros AI, cited around DORA 2025) says high-AI-adoption teams merged 98% more PRs while PR review time rose 91% and PR size grew 154%. Organizational delivery metrics stayed flat. Faros is a vendor, and another summary cites a conflicting 441% figure. — [Faros AI: DORA 2025 takeaways](https://faros.ai/blog/key-takeaways-from-the-dora-report-2025)

### Inferences
- For a team of principal engineers using agents, a tiered model is the best fit for the current state of the art. The ingredients:
  - an objective path- and size-based classifier
  - an AI first-pass on everything
  - zero required human approvals for low tier, though still visible ("Show")
  - one named human for medium
  - two for sensitive paths
  - the human who directed the agent counts as one reviewer (Anthropic's rule)
- Ship/Show/Ask maps onto tiers: Ship ≈ low tier auto-merge; Show ≈ merge-then-review on a "recently merged" queue; Ask ≈ medium/high blocking review. Its main weakness is that the *author* picks the category. 2026 practice moves that choice to an automated classifier to remove self-assessment bias.
- Post-merge review needs an owner and an SLO too. Otherwise "Show" items quietly go unreviewed.

### Gaps
- No independent (non-vendor, non-self-reported) evaluation of false-approve or escaped-defect rates for AI auto-approval.
- I didn't fetch primary sources for Shopify, Stripe, Uber, or Spotify review practices. Searches did not surface 2025-2026 primary posts on their review SLOs.

## 4. Stacked diffs/PRs and merge queues

### Takeaway
Stacking separates authoring from reviewing: the author keeps building on top of unreviewed MRs, so a slow review delays *landing* but not *working*. GitLab now has native stacked MR detection (19.1+, all tiers), a `glab stack` CLI (experiment), and merge trains (Premium+) to land queued MRs safely. The quantitative evidence is mostly vendor-sourced.

### Cited Findings
- GitLab stacked merge requests (introduced in GitLab 19.1; Free/Premium/Ultimate):
  - Stacks are auto-detected when an MR targets another open MR's source branch, and "Both merge requests must have the same author" (a 19.2 change).
  - Max 20 MRs.
  - Bottom-up merge is recommended. After the bottom merges and its branch is deleted, the next MR is retargeted to the default branch automatically.
  - The header shows the stack position ("1 of 2"). — [GitLab docs: Stacked merge requests](https://docs.gitlab.com/user/project/merge_requests/reviews/stacked_merge_requests/)
- `glab stack` CLI (Status: Experiment): one commit per diff on its own branch. `glab stack sync` pushes and creates chained MRs, and `amend` responds to feedback. — [GitLab CLI docs: glab stack](https://docs.gitlab.com/cli/stack/); [GitLab stacked diffs doc](https://docs.gitlab.com/user/project/merge_requests/stacked_diffs/)
- GitLab merge trains (Premium/Ultimate):
  - They queue MRs so that each is tested against the changes of the MRs ahead of it. A failed MR is removed and later pipelines restart.
  - "Set to auto-merge" adds an MR to the train.
  - Default maximum is 20 parallel pipelines.
  - Recommended for projects needing "pipelines passing on the default branch at all times." — [GitLab docs: Merge trains](https://docs.gitlab.com/ci/pipelines/merge_trains/)
- Graphite (vendor) on its own repo:
  - Median time to merge is 5.7h vs. an industry median of 2.7h, but 324 PRs per engineer per quarter vs. 33.
  - It argues that stacking lets individual PRs wait longer without stalling flow, and that engineers are "never blocked." This is an assertion, not a measured result.
  - Graphite's broader research: median PR time to merge ≈3.5h; excluding PRs merged without review, ≈6h, and reviews are the largest driver. — [Graphite: Graphite ships code fast](https://www.graphite.com/blog/graphite-ships-code-fast); [Graphite research: median time to merge](https://graphite.com/research/median-time-to-merge-prs)
- Graphite's stack-aware merge queue: Ramp reported a 74% decrease in median time between merges (customer-reported). — [Graphite blog](https://graphite.com/blog/the-first-stack-aware-merge-queue)
- Google: for large CLs, ask the author "to split the CL into several smaller CLs that build on each other". This is stacking in all but name. — [Google eng-practices](https://google.github.io/eng-practices/review/reviewer/speed.html)
- GitLab targets ~200-line MRs because "smaller MRs are reviewed faster and have fewer blocking discussions." — [GitLab docs](https://docs.gitlab.com/development/code_review/)

### Inferences
- Stacking moves the bottleneck from author idle time to WIP inventory and rebase churn. That's helpful for agentic workflows where agents produce many small dependent MRs. But it raises the importance of a reviewer SLO, because a stale bottom MR blocks landing the whole stack.
- GitLab's same-author constraint on stacks fits single-author agent sessions well. Merge trains plus auto-merge mean that once an MR is approved, the author never has to babysit it.

### Gaps
- No independent study quantifies stacking's effect on author-blocked time.
- I couldn't confirm how GitLab approval rules interact with stacked MRs, e.g., whether approvals carry over on retarget.

## 5. Review batching rituals: dedicated review blocks, review-before-new-work WIP limits, Kanban pull, review standups

### Takeaway
The two patterns with the most consistent backing:
- **Review at natural breakpoints, not interrupts**: Google's rule, and dedicated review windows.
- **WIP limits that make "review before starting new work" the default pull action**: Kanban.
These reduce context-switch cost while capping queue age. Evidence is mostly practitioner and tool-vendor guidance, not controlled studies.

### Cited Findings
- Google: don't interrupt focused work to review; review at the next natural break (finishing the current task, after lunch, after a meeting). — [Google eng-practices](https://google.github.io/eng-practices/review/reviewer/speed.html)
- Kanban WIP limits on the review column:
  - When the team is at its WIP limit, a developer who finishes an item should "knock out a few code reviews or join another developer for some pair programming" instead of starting new work.
  - Rationale: un-reviewed code goes stale and the author loses context.
  - "WIP limits guarantee un-reviewed code doesn't pile up." — [Atlassian: WIP limits](https://www.atlassian.com/agile/kanban/wip-limits)
- A pull system: a pair that finishes but finds the Code Review column full "must stop and offer the code review, not pick up new development work." — [TechTarget: Benefits of WIP limits](https://techtarget.com/searchsoftwarequality/tip/The-benefits-of-WIP-limits-in-Kanban)
- Exceeding WIP limits by 1-2 occasionally is fine. Exceeding by 3+ frequently means the process or the limits need adjusting. — [Microsoft Azure Boards: WIP limits](https://learn.microsoft.com/en-us/previous-versions/azure/devops/boards/boards/wip-limits)
- Practitioner reports:
  - A daily fixed one-hour afternoon review slot. — [DEV: The 3pm code review rule](https://dev.to/mpermar/the-3pm-code-review-rule-2ppf)
  - Designated review days, trading off context loss. — [Atomic Object](https://spin.atomicobject.com/?p=3675147)
- Meta "Next Reviewable Diff" is effectively a tooling version of batching: once in review mode, the next diff is queued, and review actions rose 17%. — [Meta Engineering blog](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/)

### Inferences
- For principal engineers whose focus time is expensive, use two or three fixed review windows per day plus a review-first rule. That bounds worst-case wait to roughly half a day without constant interrupts. An example: start of day, after lunch, before end of day, and always before starting a new agent task.
- In agentic workflows, "starting new work" is cheap: you kick off another agent. A WIP limit on *open MRs per author* (e.g., ≤N awaiting review) is therefore the natural forcing function. It makes authors spend idle time reviewing others' MRs instead of generating more review load. This is an inference; I found no source that tested it on agentic teams.
- A daily "review standup" walk of the board (oldest MR first) is common Kanban practice ("walk the board right to left"), but I found no dedicated source for it in this research.

### Gaps
- No rigorous study compares review windows vs. on-demand review for latency or developer satisfaction.
- No source documents WIP limits on open MRs per author for AI-agent-heavy teams.

## 6. Escalation paths on SLA breach; team working agreements

### Takeaway
Effective escalation is written down, starts with the reviewer, and is author-empowered:
1. The reviewer acknowledges or hands off early, at roughly 75% of the SLO.
2. Automated nudges go to the blocking actor.
3. The author may reassign or add a reviewer after the breach.
4. Only then does a lead or manager step in.
GitLab's handbook is the clearest public example.

### Cited Findings
- GitLab escalation ladder:
  1. The reviewer must notify the author within 36h if they can't meet the 2-business-day SLO, help find a replacement, and remove themselves.
  2. The author may remind the reviewer via Slack or add another reviewer once blocked past the SLO.
  3. "As the author of an MR you should reassign to another reviewer or maintainer if the Review-response SLO has not been met and you have been unable to contact the assignee."
  4. If the assignee is OOO, authors are expected to find a different reviewer themselves. — [GitLab Handbook](https://handbook.gitlab.com/handbook/engineering/workflow/code-review/)
- GitLab: reviewers who can't meet the SLO use the Review Workload Dashboard to find a replacement. — [GitLab docs](https://docs.gitlab.com/development/code_review/)
- Google: a reviewer who is too busy should reply quickly with a timeline, suggest other reviewers, or give broad comments. — [Google eng-practices](https://google.github.io/eng-practices/review/reviewer/speed.html)
- Automated escalation via nudges:
  - Microsoft Nudge targets the blocking actor (author *or* reviewer), cutting resolution time 60% on nudged PRs. — [arXiv 2011.12468](https://arxiv.org/pdf/2011.12468)
  - Meta NudgeBot re-targets stale diffs to the reviewers most likely to act. — [Meta Engineering blog](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/)
- Anthropic's team norm on ownership after landing: "If you land a small or medium change and something still goes wrong, it's a team norm that you usually fix it." A weekly on-call rotation and incident reviews ask which layer (AI review, tests, human) should have caught an issue. — [claude.dev](https://claude.dev/blog/solving-code-review-at-anthropic/)
- DORA: teams should know "the steps from submitted to accepted." Making the approval process explicit is itself a measured capability. — [DORA](https://dora.dev/capabilities/streamlining-change-approval/)

### Inferences
- A minimal working agreement for the described team:
  - every MR has one named reviewer at creation (no chat-only requests)
  - first response within X working hours
  - the reviewer acknowledges or hands off by X/2 if they can't do it
  - after X, the author may reassign or self-merge if the MR is low tier
  - after 2X, the item is raised at the next sync
  - a P75 wait-time metric is reviewed weekly or biweekly
- The "author may self-merge after SLO breach for low-tier changes" escape hatch combines Ship/Show/Ask with tiering. It's an inference and must be squared with compliance (section 7).

### Gaps
- I found no published case study of a breach-triggered "auto-escalate to manager" process with measured outcomes.
- No public templates from Shopify, Stripe, or Spotify were retrieved.

## 7. How compliance (SOC 2, ISO 27001) constrains non-blocking or post-merge review, and how teams satisfy it

### Takeaway
SOC 2 (CC8.1) and ISO 27001:2022 require *authorized, tested, documented changes*, plus in practice segregation of duties (someone other than the author). They don't mandate pull requests or pre-merge human approval specifically. Auditors usually look for evidence that a second person reviewed a change *before production*, not necessarily before merge. Teams satisfy this in four ways:
- (a) pre-merge peer review captured in the platform (DORA's recommended path)
- (b) pairing or mobbing evidenced by commit trailers plus sampling audits
- (c) a human merge or deploy as the approval event, after AI review (Ona)
- (d) post-merge review only if deploy is gated or emergency changes are retro-approved
Pure post-merge review with immediate deploy is the hardest to defend. Stricter regimes (SOX, FDA, GxP) may require separate approval.

### Cited Findings
- DORA:
  - A common regulatory requirement is that changes be approved by someone other than the author.
  - Peer review satisfies segregation of duties when "reviews, comments, and approvals [are] captured in the team's development platform."
  - The CAB's role shifts "from gatekeeper to process architect and information beacon." — [DORA: Streamlining change approval](https://dora.dev/capabilities/streamlining-change-approval/)
- Laforgia, "Four Eyes Without Pull Requests" (May 2026):
  - ISO/IEC 27001:2022 Annex A and SOC 2 CC8.1 require authorization, testing, environment separation, and a documented process, but "Neither standard requires pull requests."
  - A PR "is one possible implementation of a change-review control," and "the artefact alone is not evidence that review happened."
  - Proposed composite control:
    1. a signed policy naming pairing/mob as the primary four-eyes control
    2. commit trailers: `Co-authored-by`, `Reviewed-by`, and a `Solo-work:` exception naming a reviewer
    3. a pre-commit hook plus CI enforcement that the trailer identities resolve and differ from the author
    4. pairing-tool telemetry as corroboration
    5. a quarterly sampling audit (greater of 10% or 20 commits, capped at 50) by someone outside the team, with separate interviews
  - Concedes non-repudiation is weaker than PR approvals.
  - SOX, FDA medical device software, GxP, and some defence standards may require separate approval outside the pair.
  - Advice: ask the auditor which control objective they're testing. — [Andrea Laforgia substack](https://a4al6a.substack.com/p/four-eyes-without-pull-requests). Practitioner opinion, not auditor guidance.
- Ona's SOC 2 approach with AI auto-approval:
  - "The human merge is the traceable approval event."
  - The AI review comment is retained with the merging engineer's identity and timestamp.
  - Changes to classifier criteria or the review prompt need approval from the Head of Product Design and Engineering, and swapping the AI model counts as a material policy change. — [Ona](https://ona.com/stories/auto-approving-low-risk-prs)
- Anthropic: "An agent's approval never counts as a person's." The human directing the agent counts as one reviewer, and approvals are per-commit. This keeps a human accountability chain. — [claude.dev](https://claude.dev/blog/solving-code-review-at-anthropic/)
- GitLab itself uses CODEOWNERS approval combined with MR approval settings "in order to follow segregation of duties best practices." — [GitLab Handbook](https://handbook.gitlab.com/handbook/engineering/workflow/code-review/)
- Practitioner and vendor guidance on SOC 2 evidence:
  - Stale approvals are a gap. Dismiss approvals on new pushes, or require approval of the most recent push.
  - Evidence should chain ticket → PR → approved SHA → merge SHA → deploy record.
  - Emergency changes should be reviewed, documented, and retrospectively approved. — [OneUptime: Can GitHub PRs prove SOC 2 change management?](https://oneuptime.com/blog/post/2026-08-04-github-pull-requests-change-management-evidence/view); [tray.ai: SOC 2 change management](https://tray.ai/blog/soc-2-change-management/); [Sprinto: SOC 2 change management](https://sprinto.com/blog/soc-2-change-management/)
- Ship/Show/Ask explicitly excludes regulated contexts that require approval of every change. — [martinfowler.com](https://martinfowler.com/articles/ship-show-ask.html)

### Inferences
- For a SOC 2 or ISO team wanting non-blocking flow, the most defensible patterns are:
  - (1) **Tiered pre-merge review**: low tier gets AI review, and a human (often the agent-directing author with a second human on medium+) is the approval of record. Validate with the auditor whether a single human who is the author satisfies segregation of duties for low tier. Ona and Anthropic both keep a *human* event, and Anthropic still requires a second person for non-trusted authors.
  - (2) **Show-style merge with a deploy gate**: merge to main without approval, but block production promotion until post-merge review closes. This satisfies "reviewed before production."
  - (3) **Pairing/mob with trailers** for synchronous work.
- GitLab-specific levers for evidence:
  - approval rules
  - "Prevent approval by author"
  - "Remove all approvals when commits are added"
  - CODEOWNERS sections that apply only to sensitive paths
  These levers are inferred from general GitLab feature knowledge and not verified in this session; confirm against current docs.

### Gaps
- No primary AICPA or ISO text or auditor publication was retrieved. All interpretations are from practitioner or vendor sources.
- There is no authoritative ruling on whether AI-agent review plus an author-only human merge satisfies segregation of duties. It likely varies by auditor.
- I didn't verify current GitLab approval-rule setting names and tiers (e.g., which require Premium).
