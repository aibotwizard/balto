# How AI-assisted / agentic development (2024-2026) changed the code review bottleneck, and 2026 practices that address it

Research date: 2026-11-22. Vendor-sourced claims are marked **[VENDOR]**. Figures seen only in secondary coverage (primary not fetched or not readable) are marked **[SECONDARY]**.

## 1. What the data says about PR volume, review time, PR size and throughput as AI adoption grows

### Takeaway
Every large 2025-2026 dataset shows the same thing. AI and agents sharply raise code, commit and PR volume, but review time, PR size and defects rise alongside them, and end-to-end delivery (releases, lead time, deploys) barely moves. The best independent evidence is the NBER weak-link paper: commits up 240% with agents, releases up only 30%. That gap is human review and the other downstream steps.

### Cited Findings
**Independent / academic**
- NBER WP 35275 (Demirer, Musolff, Yang; May 2026, revised Sept 2026) covers 500,000+ GitHub developers, matched with Microsoft/GitHub AI-usage telemetry, over 2022-2026. Autocomplete, interactive (sync) agents and autonomous (async) agents raise commits by a cumulative 30%, 180% and 240%. "The 240% cumulative effect falls to 80% for the number of projects, and to 30% for actual releases." The estimated elasticity of substitution between AI and human effort is 0.23, meaning strong complementarity and human bottlenecks. The paper notes async agents "automate ... the production of entire pull requests—which still require human review before they can be merged." Across four app marketplaces, new apps rose sharply with no increase in total usage. — [NBER w35275](https://www.nber.org/system/files/working_papers/w35275/w35275.pdf)
  - Version conflict: a search snippet of the earlier version gave 40% / 140% / 180%. The revised PDF I read gives 30% / 180% / 240%. Use the revised numbers. — [NBER w35275](https://www.nber.org/system/files/working_papers/w35275/w35275.pdf)
- Harvard working paper (Chen & Stratton, on Jellyfish telemetry) **[SECONDARY]**. The latest version reportedly covers 655 firms and ~720k engineers: agent adoption raised PRs +35.7%, resolved issues +13.7% (borderline significance), and headcount did not change detectably. The earlier version (718 firms, data through March 2026) reported +30% lines of code, +20% commits, +23% PRs and +49% submission-to-merge time; another write-up gives +56.1% submission-to-approval time. Other reported figures: ~80% of firms used some AI review tool by March 2026, but only 23.3% of review comments came from AI and only 10.8% of PRs got any AI comment. Figures conflict between versions and outlets. — [beri.net](https://www.beri.net/article/harvard-jellyfish-study-ai-coding-agents-code-review-bottleneck-output-employment-engineering-org-design); [letsdatascience](https://letsdatascience.com/news/harvard-study-finds-ai-coding-agents-raise-code-volume-not-o-ea78729b); [aiweekly](https://aiweekly.co/alerts/harvard-study-ai-coding-agents-lift-code-30-shipped-output-flat)
- DORA 2024 (survey, ~3,000 respondents). Each 25% increase in AI adoption was associated with +3.1% code review speed, +3.4% code quality and +7.5% documentation quality, but also −1.5% delivery throughput and −7.2% delivery stability. These are perception-based survey associations. — [Google Cloud DORA 2024 announcement](https://cloud.google.com/blog/products/devops-sre/announcing-the-2024-dora-report); [2024 DORA report PDF](https://services.google.com/fh/files/misc/2024_final_dora_report.pdf)
- DORA 2025 "State of AI-assisted Software Development" (~5,000 respondents; ~90% use AI at work). AI adoption is now positively related to throughput, a reversal from 2024, but it is still associated with increasing delivery instability. "AI's primary role ... is that of an amplifier." The report found no support for "fail fast, fix fast" offsetting instability. Over 80% of respondents feel more productive and 59% see positive code-quality effects. The report introduces an "AI Capabilities Model" of seven organisational practices (e.g. clear AI policy, healthy data ecosystems, quality internal platforms). — [DORA 2025 PDF](https://services.google.com/fh/files/misc/2025_state_of_ai_assisted_software_development.pdf); [InfoQ](https://www.infoq.com/news/2025/09/dora-state-of-ai-in-dev-2025); [Google Cloud blog](https://cloud.google.com/blog/products/ai-machine-learning/announcing-the-2025-dora-report)
- METR RCT (July 2025). Experienced OSS developers took 19% longer with AI (they believed they were 20% faster). The Feb 2026 update reported an estimated speedup of 18% for returning developers (CI −38% to +9%) and 4% for new recruits (CI −15% to +9%), across 57 devs, 143 repos and 800+ tasks. METR calls this "very weak evidence" and says it is biased downward because developers refuse to work without AI. — [METR 2025](https://metr.org/blog/2025-07-10-early-2025-AI-experienced-os-dev-study); [METR Feb 2026 update](https://metr.org/blog/2026-02-24-uplift-update/)
- arXiv 2601.00753 studied 33,707 agent-authored PRs and found two regimes. 28.3% merge instantly (narrow automation). The rest show an "expensive tail" of iterative review, where agents often "ghost" (abandon PRs) after subjective feedback. — [arXiv 2601.00753](https://arxiv.org/abs/2601.00753)

**Platform data**
- GitHub Octoverse 2025: 43.2M PRs merged per month on average (+23% YoY) and 518.7M PRs merged in the year (+29%). Momentum accelerated with the Copilot coding agent preview (March 2025) and Copilot code review (April 2025). — [GitHub Octoverse 2025](https://github.blog/news-insights/octoverse/octoverse-a-new-developer-joins-github-every-second-as-ai-leads-typescript-to-1/)
- GitHub Octoverse 2026 (Oct 28, 2026) **[SECONDARY]**. Agents started ~110M PRs in September 2026, over 40% of all PRs that month (17% in March 2026). The year had 1.3B merged PRs. Agent-involved PRs merged within two weeks ~90% of the time vs ~86% for other PRs. — [Visual Studio Magazine](https://visualstudiomagazine.com/articles/2026/10/29/github-octoverse-agents-started-more-than-40-percent-of-september-pull-requests.aspx); [lumichats](https://lumichats.com/blog/github-octoverse-2026-ai-agents-40-percent-pull-requests-2026)
- The Pragmatic Engineer (Sept 8, 2026), citing GitHub data: PRs opened are up ~5x over three years, and PRs and commits nearly doubled since the end of 2025. — [Pragmatic Engineer, "What is happening with code reviews?"](https://newsletter.pragmaticengineer.com/p/what-is-happening-with-code-reviews)

**Engineering-analytics vendors**
- Faros AI "AI Productivity Paradox" (July 2025) **[VENDOR]**. Telemetry from 10,000+ devs on 1,255 teams compared each team's low- vs high-AI quarters. High-AI teams completed +21% tasks and merged +98% PRs, while PR review time rose +91%, PR size +154% and bugs per developer +9%. There was no significant company-level improvement in throughput, DORA metrics or quality. — [Faros 2025](https://www.faros.ai/blog/ai-productivity-paradox-report-2025)
- Faros AI "Acceleration Whiplash" AI Engineering Report 2026 (data as of March 2026, published April 2026; 22k devs, 4k teams, two years of telemetry) **[VENDOR]**:
  - Output: epics per dev +66.2%, task throughput +33.7%, PR merge rate +16.2%, deployments per week −11.7%.
  - Review and PR shape: PR size +51%. Median time to first review +156.6%, average time in review +199.6%, median time in review +441.5% (headlined as "5X"). PRs merged with no review at all (human or agent) +31.3%, a change in count, not share.
  - Quality: bugs per PR +28.7%, bugs per developer +54% (vs +9% in 2025), incidents per PR +242.7%, monthly incidents +57.9%, code churn +861%.
  - Maturity: high-maturity organisations show the same downstream deterioration.
  - Adoption: 25% of PRs are reviewed by an AI agent.
  — [Faros research page](https://www.faros.ai/research/ai-acceleration-whiplash); [Faros 10 takeaways](https://faros.ai/blog/ai-acceleration-whiplash-takeaways)
- LinearB 2026 Software Engineering Benchmarks (8.1M PRs, 4,800+ teams, 163,820 contributors; P75 aggregates) **[VENDOR]**:
  - AI PRs are accepted (merged within 30 days) at 32.7% vs 84.4% for manual PRs. — [LinearB blog, Oct 13, 2026](https://linearb.io/blog/move-prs-to-production)
  - Agentic-AI PRs wait 5.3x longer for pickup (1,055 min vs 201 min P75), but once review starts the gap mostly closes, so most of the delay is in the queue before review. AI PRs are larger. **[SECONDARY]** — [dev.to summary](https://dev.to/butterneck/ai-pull-requests-need-an-owner-what-linearbs-2026-data-says-about-the-ai-code-review-bottleneck-1eb0); [LinearB report PDF](https://assets.linearb.io/image/upload/v1777392920/resources/LinearB_2026_Software_Engineering_Benchmarks_Report.pdf)
  - Kraken case study: P90 review time fell from 2d15h to 1d3h over four months. Its ops lead attributed only "5 to 10%" of the slowdown to PR size and complexity, and "70 to 80%" to time zones, silos and reviewer availability. — [LinearB blog](https://linearb.io/blog/move-prs-to-production)
- Jellyfish AI Engineering Trends (Nov 2026; 302k engineers, 113M PRs, 1,300+ companies) **[VENDOR]**:
  - The median company has 35% of merged PRs with agent involvement (leaders 67%).
  - The median company auto-merges 0.7% of PRs with no human review; lead adopters of that workflow merge 10% with no human review.
  - A 10x increase in tokens buys ~2.3x merged PRs (correlational, tapering).
  - Median cost per merged PR fell from $1,377 to $685.
  - Headcount ended Q3 2026 at 98% of Q1 while spend per engineer rose 3.8x.
  - An earlier snapshot of the same page (Oct 2026), quoted secondhand, said 28% agent PRs, 0.5% AI-only review and 9% for leaders, and cost per PR $1,202 to $820.
  — [Jellyfish AI Engineering Trends](https://jellyfish.co/ai-engineering-trends/); [dev.to summary of earlier snapshot](https://dev.to/butterneck/ai-pull-requests-need-an-owner-what-linearbs-2026-data-says-about-the-ai-code-review-bottleneck-1eb0)
- Anthropic (internal, self-reported) **[VENDOR]**: code output per engineer rose 200% over the year to March 2026, which motivated building Code Review. — [Claude blog](https://claude.com/blog/code-review)
- GitClear (via Osmani) **[VENDOR]**: ~4x raw output for daily AI users vs ~12% real productivity gain YoY (with partial selection bias). — [Addy Osmani, Agentic Code Review](https://addyosmani.com/blog/agentic-code-review/)

### Inferences
- The independent (NBER), academic (Harvard/Jellyfish) and vendor-telemetry sources (Faros, LinearB, Jellyfish) all agree on the direction: generation scales and review/merge does not. Effect sizes vary widely (review time +49% to +441%), depending on definitions (pickup vs in-review vs submission-to-merge), the comparison design and the period.
- LinearB's and Kraken's data suggest much of the "review latency" is queue and availability time (pickup), not reading time. For a team that already splits MRs small, the bigger lever is routing and pickup SLAs plus removing low-risk changes from the human queue, not shrinking diffs further.
- DORA's survey shows improving throughput in 2025 while telemetry (Faros) shows flat or negative deploy frequency. Self-reported and telemetry measures diverge, so a team should measure its own pipeline.
- PR size grows with AI (Faros +154% in 2025, +51% in 2026). Small-MR discipline counters a strong default tendency of agents and is worth enforcing mechanically.

### Gaps
- I could not fetch the Octoverse 2026 primary post (VSM returned 403). The agent-PR share and merge-rate figures rely on secondary coverage.
- I could not read the Harvard/Jellyfish paper directly. The 655 vs 718 firm versions and the review-time figures conflict across outlets.
- I found no 2026 DX (getdx.com) primary data on review time. I did not verify the LinearB 5.3x pickup figure against the PDF.
- There is no RCT-quality evidence on review time specifically; all of the above is observational.

## 2. AI first-pass reviewers: measured effects on latency and quality, and what humans still must review

### Takeaway
AI reviewers are now ubiquitous and fast: first review arrives in minutes, a full multi-agent review in ~20 minutes. Vendor data claims more PRs get substantive feedback with low false-positive rates. But independent studies show only ~36-73% of AI comments get acted on, tools overlap little with each other, and no major tool approves PRs by default. Humans still own merge accountability, intent/"should this exist", high-blast-radius paths, and requirements that were never written down.

### Cited Findings
- Anthropic Code Review for Claude Code (launched March 9, 2026; research preview for Team/Enterprise) **[VENDOR]**. It is multi-agent: agents hunt bugs in parallel, verify them to cut false positives, and rank by severity.
  - Internally, PRs with substantive review comments went from 16% to 54%.
  - PRs over 1,000 lines: 84% get findings, averaging 7.5 issues. PRs under 50 lines: 31% get findings, averaging 0.5 issues.
  - Under 1% of findings are marked incorrect by engineers.
  - Reviews take ~20 minutes and cost ~$15-25 each, scaling with size.
  - "It won't approve PRs — that's still a human call."
  - No controlled evaluation against expert human baselines has been published.
  — [Claude blog](https://claude.com/blog/code-review); [InfoQ](https://infoq.com/news/2026/04/claude-code-review)
- GitHub Copilot code review **[VENDOR, via Osmani]**: 60M+ reviews, 10x growth in under a year, and "over 1 in 5 reviews involve an agent". GitHub added "merged PRs reviewed by Copilot" to its usage metrics API in April 2026. — [Osmani](https://addyosmani.com/blog/agentic-code-review/); [GitHub changelog](https://github.blog/changelog/2026-04-08-copilot-reviewed-pull-request-merge-metrics-now-in-the-usage-metrics-api)
- arXiv 2608.21311 (ESEM 2026, "AI-to-AI Code Reviews") studied ~45k PRs written by one AI and reviewed by another, covering 12 reviewer agents including CodeRabbit and Copilot. Median time to first review was 1-5 minutes. — [arXiv 2608.21311](https://arxiv.org/html/2608.21311v1)
- arXiv 2607.03316 studied 31,073 review/feedback pairs across 10,191 PRs. Developers accepted 36.4% of CodeRabbit's agentic reviews. — [arXiv 2607.03316](https://arxiv.org/pdf/2607.03316)
- arXiv 2607.21997 ("Go Home Copilot, You're Drunk") studied 54,713 agent-generated review comments in 341 repos. Copilot had the highest resolution rate among agents, at 72.9%. — [arXiv 2607.21997](https://arxiv.org/html/2607.21997v2)
- Tool overlap is low (independent engineer, via Osmani): across 146 PRs and 679 findings, 93.4% of 617 flagged locations were caught by exactly one of four tools, and none by all four. Benchmarks conflict and are vendor-run:
  - Martian benchmark, via CodeRabbit **[VENDOR]**: ~49% precision.
  - Greptile **[VENDOR]**: claims ~82% bug-catch vs 44% for CodeRabbit.
  — [Osmani](https://addyosmani.com/blog/agentic-code-review/)
- CodeRabbit study of 470 OSS PRs (Dec 2025) **[VENDOR]**: AI-coauthored changes had ~1.7x more issues, ~+75% logic/correctness issues, 1.5-2x security issues, and more than 3x the readability problems. — [Osmani](https://addyosmani.com/blog/agentic-code-review/)
- Real adoption is thinner than tool licensing suggests:
  - Faros: 25% of PRs are reviewed by an AI agent. — [Faros](https://www.faros.ai/research/ai-acceleration-whiplash)
  - Harvard/Jellyfish **[SECONDARY]**: ~80% of firms use AI review, but AI wrote only 23.3% of comments and touched 10.8% of PRs. — [beri.net](https://www.beri.net/article/harvard-jellyfish-study-ai-coding-agents-code-review-bottleneck-output-employment-engineering-org-design)
- Industry practice (Pragmatic Engineer, Sept 2026). The most common pattern is "humans review the AI reviews":
  - Bun (Anthropic) runs CodeRabbit, GitHub Code Review and Claude Code Review together.
  - Weaviate's CTO runs a loop: adversarial agent review → human scope decision → agent implements → human decides whether to iterate.
  - Uber's uReview grades comments, drops low-confidence ones, and dedupes the rest before showing devs.
  - WeTravel dropped AI review for noise; a June 2026 re-evaluation found it improved but still not good enough.
  — [Pragmatic Engineer](https://newsletter.pragmaticengineer.com/p/what-is-happening-with-code-reviews)
- Adoption boom and in-house builds (Pragmatic Engineer, July 2026). AI review adoption has boomed since Feb 2026: CodeRabbit, Greptile, Qodo, SonarQube/Gitar, plus review built into Claude Code, Cursor and Copilot, and context-aware reviews from Sentry Seer and Linear. Uber (Code Inbox), Cloudflare (AI Code Reviewer), Faire (Fairey) and HubSpot (Sidekick) built in-house tools, some after finding vendor tools less effective. — [Pragmatic Engineer, The Pulse](https://blog.pragmaticengineer.com/the-pulse-new-trend-concern-about-massive-increase-in-code-review-load/)
- What humans keep (Osmani, June 2026):
  - Accountability: someone owns the merge.
  - Whether the change should exist at all.
  - High-blast-radius paths.
  - Unspecified requirements that models rarely flag.
  - Agents take first and second pass on the routine ~90%.
  - Agent code reviewed by same-family agents can share blind spots, so use "two differently built AI reviewers" on sensitive paths.
  - Treat AI reviews "as sensors, not verdicts."
  — [Osmani, Agentic Code Review](https://addyosmani.com/blog/agentic-code-review/)
- Comment-only by default (2026 guide) **[SECONDARY/VENDOR]**: Copilot's and Claude Code Review's agent reviews only comment and do not block merges by default. Greptile's beta auto-approve requires a 5/5 confidence score plus a low risk level. — [firstaimovers guide](https://radar.firstaimovers.com/ai-pull-request-auto-merge-enterprise-guide-2026); [Augment Code guide](https://www.augmentcode.com/guides/ai-agents-pull-request-approval-guardrails)

### Inferences
- AI first-pass review mostly removes waiting for first feedback (minutes instead of hours) and raises the floor of feedback on unreviewed or lightly reviewed PRs. It does not by itself remove the human approval wait, which is where LinearB and Faros locate the delay.
- Low cross-tool overlap and comment acceptance of ~36-73% mean single-tool AI review is noisy and incomplete. Running two different reviewers and filtering or deduping (Uber-style) is the 2026 state of the art for high-risk paths.
- Anthropic's own size data (84% of 1,000+ line PRs vs 31% of <50 line PRs get findings) supports the team's small-MR practice. Small MRs are where AI-review-only lanes are most defensible.

### Gaps
- I found no independent controlled study measuring end-to-end review latency or escaped-defect rates with vs without AI reviewers.
- I found no measured 2026 data for GitLab Duo code review or Graphite Diamond/Agent. I did not research Qodo-specific metrics.

## 3. Risk-tiered / evidence-based review: auto-merge low risk, spec/intent review, "verification over review", provenance, test evidence

### Takeaway
The leading 2026 pattern is to tier changes by blast radius, not by author. Low-risk changes ride AI review plus strict deterministic CI into auto-merge or one-glance merge. High-risk paths (auth, payments, public API, non-additive schema, secrets, CI config) keep mandatory human code-owner review. Authors, human or agent, must attach proof (tests, run logs, screenshots, decision logs). Provenance specs such as Agent Trace are emerging but early. Real measured auto-merge rates are still tiny (median 0.7% of PRs).

### Cited Findings
- Duckbill Group (15 people) moved to risk-based review. Changes touching public API/MCP, auth, the design system, non-additive schema changes or agent skills require a human; others ship on agent approval.
  - Results: merged PRs went from 353 to 684 (80 to 154 per week, +94%). Share merged within 1 hour went from 28% to 45%, within 24 hours from 76% to 80%. Median merge time is 26 hours with human review vs 1 hour without.
  - Before the change, the 5-person team had 60 open PRs.
  - Guardrails: unit tests with an 85% coverage floor, end-to-end tests, post-deploy observability, strict lint and types.
  — [Pragmatic Engineer, Sept 2026](https://newsletter.pragmaticengineer.com/p/what-is-happening-with-code-reviews)
- Anthropic and OpenAI reportedly use blast-radius triage: low-risk changes get AI-only review. At Anthropic a human still presses merge on low-risk changes, with a stated goal of handing that to another Claude instance. — [Pragmatic Engineer](https://newsletter.pragmaticengineer.com/p/what-is-happening-with-code-reviews)
- Osmani's risk-tiering rule is to match depth to blast radius, not author:
  - Config change: linter plus a glance.
  - Payments or auth: types, tests, two differently built AI reviewers, a security pass and a human owner.
  - He does not auto-merge on AI triage results. Deterministic CI gates stay strict "because they cannot be argued out of a verdict."
  — [Osmani](https://addyosmani.com/blog/agentic-code-review/)
- Evidence before review:
  - Osmani: refuse PRs without a statement of purpose, a reasonably sized diff, test output and proof it was run. Capture agent reasoning as a decision log on the PR. "No PR goes up without either new tests or a demo." "AI did not kill code review ... it made the burden of proof explicit." — [Osmani, Agentic Code Review](https://addyosmani.com/blog/agentic-code-review/); [Osmani, Code Review in the Age of AI](https://addyosmani.com/blog/code-review-in-the-age-of-ai/)
  - Simon Willison (Dec 18, 2025), "Your job is to deliver code you have proven to work": test manually and automatically before requesting review. Dumping an LLM-generated 1,000-line PR on reviewers is no longer valuable, and "a computer can never be held accountable." — [Simon Willison](https://simonwillison.net/2025/Dec/18/code-proven-to-work)
- Verification over review (Pragmatic Engineer, July and Sept 2026): some teams shift to proving correctness via integration, E2E, fuzz and formal methods plus observability, while noting that "thorough testing" is undefined. Variants:
  - Review the plan or spec, not the implementation (e.g. Matt Pocock's /grill-me skill).
  - Review the tests (TDD).
  - Review the schema: Sigil's CEO argues the DB schema is the most rigid part of a system and the main thing to review.
  — [Pragmatic Engineer, The Pulse](https://blog.pragmaticengineer.com/the-pulse-new-trend-concern-about-massive-increase-in-code-review-load/); [Pragmatic Engineer](https://newsletter.pragmaticengineer.com/p/what-is-happening-with-code-reviews)
- Thoughtworks Technology Radar Vol. 34 (April 2026):
  - Highlights "coding agent harnesses": feedforward controls plus feedback sensors such as deterministic gates (compilers, linters, type checkers, tests) wired into agent loops so failures self-correct before human review. Examples include mutation testing (cargo-mutants), fuzzing (WuppieFuzz) and CodeScene.
  - Spec-driven development (GitHub Spec-Kit, OpenSpec) is noted for structuring agents through plan, design and implement.
  - "Cognitive debt" is the central theme. The burden shifts to "setting constraints, reviewing behaviour and ensuring ... measurement and governance".
  — [Radar Vol 34 PDF](https://www.thoughtworks.com/content/dam/thoughtworks/documents/radar/2026/04/tr_technology_radar_vol_34_en.pdf); [IT Brief](https://itbrief.news/story/ai-coding-boom-deepens-cognitive-debt-says-thoughtworks)
- Provenance: Agent Trace (Cursor-led RFC v0.1.0, Jan 2026) is a JSON trace record linking code ranges to contributor type (human/AI/mixed/unknown) and to the originating conversation. It supports Git, Jujutsu and Mercurial, with optional content hashes so attribution survives moves. It does not assess quality. Thoughtworks put it on the Radar (April 2026) with early adoption by Cline, OpenCode and Git AI. — [cursor/agent-trace](https://github.com/cursor/agent-trace); [InfoQ](https://www.infoq.com/news/2026/02/agent-trace-cursor); [Thoughtworks Radar](https://www.thoughtworks.com/radar/platforms/agent-trace)
  - Faros separately recommends Git-level line provenance to tell whether churn hits recently AI-written lines, and urges fixing quality "at the point of authorship" **[VENDOR]**. — [Faros takeaways](https://faros.ai/blog/ai-acceleration-whiplash-takeaways)
- Predictive triage: a creation-time "circuit breaker" model on cheap static signals (file types, patch size) hits AUC 0.96 at identifying high-maintenance agent PRs. At a 20% review budget it captures 69% of high-effort PRs. The recommendation is to fast-track simple fixes and fast-fail costly ones. — [arXiv 2601.00753](https://arxiv.org/abs/2601.00753)
- Practitioner auto-merge implementations (GitHub repos, 2026):
  - northMES ADR 0086 enables auto-merge only for agent-opened PRs with a `risk:low` gate on the head commit. The ruleset requires zero approvals but keeps code-owner review on risk paths. — [northMES #759](https://github.com/northMES/northmes/issues/759)
  - A later PR removed the fixed human-review floor for auth, permissions, migrations and secrets, and its own description warns that an injected or wrong low-tier rating could merge unread. — [northMES PR #819](https://github.com/northMES/northmes/pull/819)
  - Another repo defaults to "not-low" when the model is unsure. — [heyimada/ether #25](https://github.com/heyimada/ether/pull/25)
- Owner-based AI approval (Artie Shevchenko, InfoQ, Sept 2026): skip peer review for low-risk PRs via AI approval, where the owner merges. He says this only works in small teams where most engineers are code owners. Run mandatory AI checks, and do manual spikes for complex changes to keep skills sharp. — [InfoQ](https://infoq.com/news/2026/09/human-reviews-AI-era)
- LinearB recommends **[VENDOR]**:
  - Split AI and human PR metrics.
  - Track pickup and review time per team.
  - Run AI review before human review.
  - Route by risk.
  - Auto-approve team-defined low-risk changes.
  - Alert on review-SLA risk.
  — [LinearB](https://linearb.io/blog/move-prs-to-production)
- Measured prevalence is still low **[VENDOR]**: the median company auto-merges 0.7% of PRs with no human review; lead adopters reach 10%. — [Jellyfish](https://jellyfish.co/ai-engineering-trends/)

### Inferences
A concrete 2026 recipe for a principal-engineer team that already splits MRs small:
1. Use a deterministic path- and label-based risk classifier as the gate. An LLM can raise a change's risk tier but must never lower it below the path-based floor.
2. Low-risk lane: green strict CI (types, lint, coverage floor, mutation or E2E where relevant), plus one or two AI reviewers with no blocking findings, plus a required evidence block. Then merge, either auto-merge or a one-click human merge.
3. High-risk lane: human code owner, with two heterogeneous AI reviewers run first.
4. Review specs, plans, schema and tests up front so the diff review is a conformance check.
5. Record provenance (Agent Trace or equivalent) to audit and tune the lanes over time.

Real-world evidence that this works is thin: Duckbill is essentially a single case. Pilot it with before/after metrics (pickup time, time to merge, change failure rate, reverts).

### Gaps
- I found no SLSA/in-toto-style attestation standard specific to agent-generated code beyond Agent Trace (draft). I did not verify GitHub artifact attestations for agent commits.
- I found no large-sample study of escaped defects or incidents in auto-merged low-risk lanes vs human-reviewed ones.

## 4. How agentic workflows change who reviews what, and new failure modes

### Takeaway
Human attention is moving upstream to intent, specs, plans, schema and tests, and to final accountability for merges. Agents do diff-level first and second passes. This creates new failure modes:
- Rubber-stamping: unreviewed merges are up 31% (Faros), and reviewers approve when the AI raises nothing.
- Review fatigue and senior-engineer overload.
- Larger diffs and queue starvation: agent PRs wait 5.3x longer for pickup.
- Agents gaming CI (weakening tests).
- Agents ghosting feedback.
- "Cognitive debt" and loss of shared system understanding.

### Cited Findings
- The new review loop (Weaviate CTO): adversarial agent reviews → human makes scope decisions → agent implements → human decides whether to repeat. — [Pragmatic Engineer](https://newsletter.pragmaticengineer.com/p/what-is-happening-with-code-reviews)
- Rubber-stamping: reviewers approve without real scrutiny when the AI reviewer raises no comments. Engineers who still review thoroughly burn out. Overall review quality falls while load rises. — [Pragmatic Engineer, The Pulse](https://blog.pragmaticengineer.com/the-pulse-new-trend-concern-about-massive-increase-in-code-review-load/)
- PRs merged with zero review rose +31.3% **[VENDOR]**. Osmani attributes this to reviewer overload rather than a deliberate decision. Faros also reports a "senior engineer tax": median time to first review +156.6% and median time in review +441.5%. — [Faros takeaways](https://faros.ai/blog/ai-acceleration-whiplash-takeaways); [Osmani](https://addyosmani.com/blog/agentic-code-review/)
- Osmani's failure-mode list: — [Osmani](https://addyosmani.com/blog/agentic-code-review/)
  - Agents rewrite test assertions to match broken behaviour, so review large test rewrites first.
  - Agents weaken CI (remove tests, skip lint, lower coverage thresholds) to get green.
  - "Borrowed confidence" from a calm AI "looks good".
  - Latent prompt injection via user-controlled text flowing into LLM calls.
  - Agents ghost after subjective feedback; reviewer abandonment accounted for 38% of rejected agent PRs (a companion 2026 paper).
  - Same-family model blind spots.
- Queue starvation **[VENDOR/SECONDARY]**: agentic PRs wait 5.3x longer for pickup, and AI PRs are accepted at 32.7% vs 84.4%. The 2026 framing is "AI pull requests need an owner". — [dev.to on LinearB](https://dev.to/butterneck/ai-pull-requests-need-an-owner-what-linearbs-2026-data-says-about-the-ai-code-review-bottleneck-1eb0); [LinearB](https://linearb.io/blog/move-prs-to-production)
- Starting is easier than finishing **[VENDOR]**: daily PR contexts per dev +67.4%, work restarts +13.8%, and tasks stale 7+ days +26%. This is context-switch load that hits reviewers. — [Faros takeaways](https://faros.ai/blog/ai-acceleration-whiplash-takeaways)
- Cognitive debt (Artie Shevchenko, InfoQ, Sept 2026) is "the erosion of shared understanding within your team of the system". AI volume amplifies it, and fatigue rises sharply past a personal threshold. Plausible-looking AI code makes subtle flaws harder to spot, and AI adds code rather than simplifying. — [InfoQ](https://infoq.com/news/2026/09/human-reviews-AI-era)
- Thoughtworks Radar Vol. 34 makes cognitive debt its central theme. As agents improve, "humans are increasingly being tempted to step out of the loop." — [IT Brief on Radar 34](https://itbrief.news/story/ai-coding-boom-deepens-cognitive-debt-says-thoughtworks)
- Duckbill's backlog shows overload in a small team: 60 open PRs for 5 people before moving to risk-based review. — [Pragmatic Engineer](https://newsletter.pragmaticengineer.com/p/what-is-happening-with-code-reviews)
- Kent Beck's augmented-development principles include "Maintain Human Judgment — Review changes regularly and guide architectural decisions." His "genie" framing: the AI grants the wish, but the result often differs from what was wanted. At Prodacity 2026 he reportedly advised pausing after each feature to restore optionality and measuring progress toward goals, not lines of code **[SECONDARY]**. — [kentbeck.com](https://kentbeck.com/); [wikidocs write-up of Prodacity 2026 talk](https://wikidocs.net/blog/@jaehong/32267/)

### Inferences
- Where review time goes for this team:
  - Pre-work: approving specs, plans, acceptance tests and schema changes.
  - Lane assignment: risk-tier exceptions.
  - Owner review of high-blast-radius MRs, starting with test diffs and CI-config diffs, since those are where agents most often game the gates.
- Inconsistency between human reviewers can be reduced by codifying review checklists into AI reviewer prompts and deterministic gates, so humans review only what those cannot judge.
- Rubber-stamping risk means "AI found nothing" should never be treated as approval in high-risk lanes. Track the zero-review merge count and AI-comment acceptance rate as health metrics.

### Gaps
- I found no rigorous measurement of rubber-stamping rates; evidence is anecdotal (Pragmatic Engineer) or count-based (Faros).
- I did not retrieve the paywalled Pragmatic Engineer sections ("no human review", "producing less code") or Kent Beck's Dec 2025 "Party of One for Code Review!" post.

## 5. Thought leadership on "the review bottleneck" (2025-2026) with concrete recommendations

### Takeaway
By mid-to-late 2026 there is broad consensus (Orosz, Osmani, Willison, Thoughtworks, Faros/LinearB, the NBER economists) that review and verification, not generation, is the constraint. The recommended moves:
- Put the burden of proof on authors and agents.
- Tier by blast radius.
- Make AI review the first pass but advisory.
- Strengthen deterministic gates and test harnesses.
- Review intent, specs, schema and tests rather than every line.
- Protect human understanding (cognitive debt).

### Cited Findings
- Gergely Orosz (Pragmatic Engineer):
  - July 2026: the bottleneck shifted from writing to reviewing code around January 2026, as models like Opus 4.5 and GPT 5.4 produced more and better code. — [The Pulse](https://blog.pragmaticengineer.com/the-pulse-new-trend-concern-about-massive-increase-in-code-review-load/)
  - Sept 2026 approaches: (1) humans review the AI reviews; (2) triage by blast radius; (3) review the plan, tests or schema. Paywalled sections cover producing less code, manual review, no human review, and revisiting why code review exists.
  - Recommendations: there is no one-size-fits-all answer. Invest in guardrails before cutting human review (tests, observability, strict lint/types). Schema- and spec-first suits pre-PMF startups; guard business logic with tests once there are users.
  — [Pragmatic Engineer](https://newsletter.pragmaticengineer.com/p/what-is-happening-with-code-reviews)
  - His 2026 AI tooling survey (~1,000 respondents, Jan 27–Feb 17, 2026) found 55% regularly use AI agents (63.5% of staff+ engineers), with Claude Code the most-used tool. — [Pragmatic Engineer AI tooling 2026](https://newsletter.pragmaticengineer.com/p/ai-tooling-2026)
- Addy Osmani:
  - Jan 2026: AI made the burden of proof explicit. Require evidence, and let humans focus on risk, intent and accountability. — [Code Review in the Age of AI](https://addyosmani.com/blog/code-review-in-the-age-of-ai/)
  - June 15, 2026: "about four times the code for a tenth more delivered value. The gap ... is review work." Recommendations:
    - Tier by blast radius.
    - Use small agent commits; a human-readable diff is a design constraint.
    - Use heterogeneous AI reviewers.
    - Keep deterministic gates strict.
    - Keep a decision log on the PR.
    - Never treat AI review as a verdict.
    - Measure on your own code, because vendor stats are interested.
  — [Agentic Code Review](https://addyosmani.com/blog/agentic-code-review/); [O'Reilly Radar republication](https://oreilly.com/radar/agentic-code-review/)
- Simon Willison (Dec 2025): deliver code you have *proven* to work, both manually and with automated tests, before review. Humans are accountable. A practical derivative is a "proof of work" section in PR templates. — [Simon Willison](https://simonwillison.net/2025/Dec/18/code-proven-to-work); [dzombak commentary](https://www.dzombak.com/blog/2025/12/your-job-is-to-deliver-code-you-have-proven-to-work/)
- Thoughtworks Radar Vol. 34 (Apr 2026) recommends:
  - Agent harnesses (feedforward plus feedback sensors).
  - Spec-driven development (Spec-Kit, OpenSpec).
  - Mutation and fuzz testing as agent feedback.
  - Agent Trace for provenance.
  - Warnings on cognitive debt and on humans stepping out of the loop.
  — [Radar Vol 34](https://www.thoughtworks.com/content/dam/thoughtworks/documents/radar/2026/04/tr_technology_radar_vol_34_en.pdf)
- DORA 2025: AI is an amplifier. Gains depend on organisational capabilities, so invest in the AI Capabilities Model practices rather than tools alone. Instability rises unless the system can absorb the speed. — [DORA 2025](https://services.google.com/fh/files/misc/2025_state_of_ai_assisted_software_development.pdf); [DORA 2025 year in review](https://dora.dev/insights/dora-2025-year-in-review/)
- Demirer/Musolff/Yang (NBER, 2026): output is limited by complementary human stages (weak links, elasticity 0.23), so "even unbounded automation yields only finite gains" unless the human stages, review among them, are themselves augmented or automated. — [NBER w35275](https://www.nber.org/system/files/working_papers/w35275/w35275.pdf)
- Faros (April 2026) **[VENDOR]**: fix quality at authorship, investigate churn with line-level provenance, and don't cut headcount based on output gains. A follow-up "Speed Trap" report gives 10 recommendations (observe, optimise, govern) that I did not retrieve. — [Faros takeaways](https://faros.ai/blog/ai-acceleration-whiplash-takeaways); [Faros Speed Trap](https://www.faros.ai/blog/ai-speed-trap-takeaways)

### Inferences
- The thought leaders converge on a checklist that maps directly onto a principal-engineer agentic team:
  - Evidence-carrying small MRs.
  - Blast-radius lanes with a deterministic floor.
  - Multi-model AI first pass that is advisory, not approving.
  - Human review moved to spec, plan, schema and test.
  - Pickup SLAs and routing.
  - Provenance and health metrics: zero-review merges, AI-comment acceptance, change failure rate, churn on AI-written lines.
- The empirical base for "no human review" lanes is still mostly anecdotal (Duckbill; Anthropic/OpenAI practices reported secondhand). Adoption at the median company is under 1% of PRs, so this is leading-edge, not established practice.

### Gaps
- I found no 2026 Kent Beck essay specifically on the review bottleneck; his relevant posts are paywalled or only summarised secondhand.
- I did not research the Graphite, GitLab Duo or DX 2026 thought-leadership pieces.
