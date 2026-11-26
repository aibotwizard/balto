# Evidence from Google and Meta on code review

**Status:** research summary · 22 November 2026
**Sources:** the [research report](../reports/Code%20review%20latency%20in%20agentic%20teams.md) and the [agent-era research notes](../research_notes/Big%20tech%20review%20research%20in%20agent%20era/big_tech_agent_era.md). Figures marked *secondary* were not read in the original publication.

## The short version

- **The best controlled evidence on review waiting time is from before AI agents.** Meta's reviewer-assignment and reminder experiments and Google's case study date from 2018–2023.
- **Neither company has re-tested those fixes on agent-written code.** Meta's own 2026 paper calls its 2025 review data "pre-agentic" and says the results may not hold under agents.
- **Their agent-era work changes who or what reviews**, not how fast people respond: AI reviewers, risk scoring, and landing low-risk changes without a person. Almost all of it is observational.
- **The one randomized result from the AI era is a warning.** At Meta, showing AI-suggested fixes to reviewers made reviews slower. Showing them only to authors did not.
- **They disagree on whether AI may approve code.** Meta lets a gated subset land with no human review. Google's public material keeps a human approver on every change.

## How to read the tables

| Label | Meaning |
|---|---|
| **Before AI** | Data from before AI wrote a meaningful share of code (up to about 2023) |
| **Completion era** | AI suggests code while a person writes (about 2023 to early 2025) |
| **Agent era** | AI agents write whole changes (2025 onward) |
| **Randomized trial** | People or changes were assigned to groups at random; the strongest evidence |
| **Production data** | Measured on real work, without a control group |
| **Observational** | A comparison between groups that differ in other ways too |
| **Survey / guidance / self-report** | What people say, or what a company recommends, without measurement |

## Google

### Before AI

| Finding | Source | Kind |
|---|---|---|
| The median wait for first feedback is under an hour for small changes and about 5 hours for very large ones. The median for the whole review is under 4 hours. | [Sadowski et al., 2018](https://sback.it/publications/icse2018seip.pdf): 9 million reviewed changes | Production data |
| The median change is 24 lines. The median number of reviewers is one, and fewer than a quarter of changes have more than one. Ownership rules say who may approve. | [Sadowski et al., 2018](https://sback.it/publications/icse2018seip.pdf) | Production data |
| Interviewees named organizational and geographic distance as the main cause of delay. | [Sadowski et al., 2018](https://sback.it/publications/icse2018seip.pdf): 12 interviews | Survey |
| Respond within one business day at most. Do not interrupt focused work to review; review at the next natural break. Quick individual responses matter more than finishing the whole review fast. A fast "approved with comments" is a legitimate response. | [Google engineering practices](https://google.github.io/eng-practices/review/reviewer/speed.html) | Guidance |
| Teams with faster code reviews have 50% higher software delivery performance. | [DORA 2023](https://dora.dev/research/2023/dora-report/2023-dora-accelerate-state-of-devops-report.pdf): 36,000 respondents | Survey correlation |

### Completion era

| Finding | Source | Kind |
|---|---|---|
| A 25% rise in AI adoption goes with 3.1% faster code review, but 1.5% lower delivery throughput and 7.2% lower stability. | [DORA 2024](https://dora.dev/research/2024/2024-DORA-Report-Infographic.pdf) | Survey correlation |
| More than 8% of review comments were resolved with an AI-suggested edit by mid-2024. No effect on review time was published. | [Google Research, June 2024](https://research.google/blog/ai-in-software-engineering-at-google-progress-and-the-path-ahead/) | Production data |
| An AI system that posts best-practice comments during review was deployed to tens of thousands of developers. No waiting-time or acceptance figure in the paper. | [AutoCommenter, 2024](https://arxiv.org/abs/2405.13565) | Self-report |
| In AI-driven code migrations, a developer checks each change first, and then it goes to the code's owners for approval. Getting owners' attention for large rollouts was slow. Three developers, 595 changes, about 74% AI-generated. | [Ziftci et al., 2025](https://arxiv.org/html/2504.09691v1) | Case study |

### Agent era

| Finding | Source | Kind |
|---|---|---|
| Faster authors mean "a significantly increased cognitive load for the reviewer". AI lets authors produce very large changes that the reviewer still audits line by line. Advice: give AI feedback to the author before review, run review agents ahead of people, work in small batches. | [DORA insight, March 2026](https://dora.dev/insights/balancing-ai-tensions/): 1,110 responses from Google engineers, Q3 2025 | Survey, no numbers |
| AI adoption now goes with higher throughput but still lower stability. More change volume leads to instability without strong testing and fast feedback. | [DORA 2025](https://cloud.google.com/blog/products/ai-machine-learning/announcing-the-2025-dora-report): nearly 5,000 respondents | Survey correlation |
| An AI reviewer for Linux kernel patches ran 241,000 reviews. Patches with a clean AI review needed a follow-up fix 0.9% of the time, against 7.6% for patches merged despite a critical warning. It only comments; it cannot approve. The authors say it is too early for strong claims. | [Sashiko, November 2026](https://cloud.google.com/blog/products/application-development/lessons-from-building-sashiko-an-agentic-code-review-system) | Observational, Linux kernel only |
| One team's practices: no style comments on agent-written code, approval conditional on passing tests to avoid 12-hour time-zone delays, an AI-written summary and risk note on every change, quiet hours because "developers start clicking Approve reflexively". | [Google Cloud CTO office, April 2026](https://cloud.google.com/transform/when-ai-writes-the-code-who-reviews-it-cto-google-cloud) | One team's account, no numbers |
| Authors must review and understand every change they send, with or without AI. Review needs two human reviewers. A human reply must get a human reply. | [Chromium AI policy](https://chromium.googlesource.com/chromium/src/+/refs/tags/148.0.7778.96/agents/ai_policy.md) | Policy |
| About 75% of new code at Google is AI-generated and then approved by engineers. | Sundar Pichai, April 2026, *secondary* ([The Decoder](https://the-decoder.com/google-says-75-percent-of-its-new-code-is-now-written-by-ai/)) | Claim, method undefined |

**What Google has not published:** any measurement of review waiting time, reviewer load or review quality for agent-written changes, which is the number its 2018 study gave for human-written ones.

## Meta

### Before AI

| Finding | Source | Kind |
|---|---|---|
| Developer dissatisfaction follows the slowest 25% of reviews, not the average. Changes open longer than about 24 hours "feel slow". | [Meta Engineering, 2022](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/); [summary of Shan et al.](https://newsletter.getdx.com/p/accelerating-code-reviews-with-nudges) | Survey matched to production data |
| Review duration could not be predicted. The strongest predictor was the day of the week. With weekends removed, change size and reviewers' meeting load explained little. | [Meta, FSE 2022](https://2022.esec-fse.org/details/fse-2022-industry/7/Understanding-Why-We-Cannot-Model-How-Long-a-Code-Review-Will-Take-An-Industrial-Cas) | Production data |
| A reminder after 24 hours without action cut average time in review by 7% and changes waiting more than 3 days by 12%. Time reviewers spent looking at each change did not drop. | [Meta Engineering, 2022](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/): 30,000+ engineers | Randomized by group |
| Showing the next change to review right after a review raised review actions per day by 17%. | [Meta Engineering, 2022](https://engineering.fb.com/2022/11/16/culture/meta-code-review-time-improving/) | Production data |
| When only a team was assigned, picking one named person cut time in review by 11.6%, with no extra reviewer effort. | [Rigby et al., 2023](https://arxiv.org/html/2312.17169v2): 12,500 authors | Randomized trial |
| A much more accurate reviewer recommender (59% to 73%) did not change review time. Picking the least-loaded person did not either. Balancing load did cut the busiest reviewer's workload by 18% without slowing reviews. | [Rigby et al., 2023](https://arxiv.org/html/2312.17169v2) | Randomized trial |

### Completion era

| Finding | Source | Kind |
|---|---|---|
| Showing AI-suggested fixes to reviewers and authors raised time in review by 5.5% and reviewer time by 6.7%. Showing them to authors only, collapsed for reviewers, removed the slowdown. | [MetaMateCR, 2025](https://arxiv.org/html/2507.13499v1): trials October–December 2024 | Two randomized trials |
| A higher share of AI-written code goes with about 8% shorter review. The authors say this may reflect where AI is used, call the data "pre-agentic", and say it "may weaken under agentic workflows". They repeat that review time depends on reviewer workload, absence and time zones and cannot be modeled well. | [Mockus et al., ESEM 2026](https://drops.dagstuhl.de/storage/00lipics/lipics-vol394-esem2026/LIPIcs.ESEM.2026.93/LIPIcs.ESEM.2026.93.pdf): 10,000+ developers, 400,000 changes, spring 2025 | Observational |
| A model scores each change's risk of causing a production incident. It has 19 uses, including choosing reviewers. No effect on review time reported. | [Diff Risk Score, 2025](https://engineering.fb.com/?p=22791) | Self-report |

### Agent era

| Finding | Source | Kind |
|---|---|---|
| Changes per developer per month rose 51% in a year, more than 80% of that from agents. Lines per human-written change rose 106%. The share of changes reviewed within 24 hours is dropping (no number given). | [RADAR, 2026](https://arxiv.org/html/2605.30208) | Self-report |
| A system reviewed 535,290 low-risk changes and landed 331,720 of them without a human reviewer. Their revert rate was one third, and their incident rate one fiftieth, of other changes. The authors say this is "not a causal estimate": the system only takes the lowest-risk changes. | [RADAR, 2026](https://arxiv.org/html/2605.30208) | Observational |
| "Low risk" is a six-step filter: who wrote it, eligibility, static rules, a risk score, an AI review with high confidence, then deterministic validation. Human-written changes qualify only in the lowest-risk 5%. | [RADAR, 2026](https://arxiv.org/html/2605.30208) | Design description |
| A kind of agent work earns the right to land without review: a 60-day record with zero production incidents, low revert and rejection rates, and a daily cap. Bot changes land after a delay in which a person can reject them. Human-written ones get a review after landing, or none. | [RADAR, 2026](https://arxiv.org/html/2605.30208) | Design description |
| AI-written lint fixes sent to a dedicated reviewer team were accepted 83% of the time. Fixes sent to spread-out code owners were accepted 31% of the time, and ignored ones were often abandoned and recreated. Human review was always required. | [WhatsCode, 2025](https://arxiv.org/html/2512.05314v1): 3,000+ accepted AI changes over 25 months | Observational |
| Some reviewers assumed no responsibility for AI changes they approved; others assumed all of it. The authors recommend that reviewers own what they approve. | [WhatsCode, 2025](https://arxiv.org/html/2512.05314v1) | Observation |

**What Meta has not published:** any update to its reminder, review-queue or reviewer-assignment experiments for agent-written changes, a number for the decline in 24-hour reviews, or a policy on who answers for an agent-written change.

## Where Google and Meta agree and differ

| Question | Google | Meta |
|---|---|---|
| Is review now the bottleneck? | Yes, stated without numbers | Yes, with volume numbers |
| Can review time be predicted? | Not addressed | No, confirmed again in 2026 |
| Where should AI review output go? | To the author before review | To the author; showing it to reviewers slowed them |
| May AI approve a change? | No published case; a human approves every change | Yes, for a gated low-risk subset |
| Is an AI review verdict useful? | Yes as a risk signal: a clean review predicts fewer follow-up fixes | Yes as one of six gates |
| Who should review agent-written changes? | Code owners; two people in Chromium | A dedicated reviewer works better than spread-out owners |
| Has the named-reviewer or reminder evidence been re-tested with agents? | No | No |

## What this changes in Balto

Each row is a design change that follows from the evidence above. The [workflow](workflow.md) shows them together.

| # | Change | Evidence | Strength | Where |
|---|---|---|---|---|
| R1 | **AI review output goes to the author first.** A person is asked to review only after the author has answered the AI findings. Reviewers see a count, not the findings. | Meta's randomized trials; Google's DORA advice | Strong | UC-16, constitution article 20 |
| R2 | **Keep one named reviewer, the reminder ladder and the review queue**, and say plainly that their numbers are from before agents. | Meta's randomized trials; nothing newer contradicts them | Strong before AI, untested after | UC-05, UC-06, UC-09 |
| R3 | **Balto measures its own effect.** Agent-written MRs are reported separately, and every change to the working agreement can be compared before and after. | Neither company has re-tested; Meta says its data may not transfer | — | UC-13, constitution article 23 |
| R4 | **An AI verdict can raise caution but never lower it.** An open critical AI finding keeps an MR out of the Low lane and is shown to the reviewer as a count. "Merged despite a critical AI finding" becomes a health check. | Google's Sashiko data; Meta's filter | Observational | UC-15, UC-13, constitution article 21 |
| R5 | **The Low lane is a filter of several gates, not one path rule**, and a kind of agent work must earn it with a track record, under a daily cap. It is lost on the first revert. | Meta RADAR | Observational, one company | UC-15, constitution article 22 |
| R6 | **Low-lane changes are verified after merge** by a named person on a clock. | Meta RADAR's review after landing | Design description | UC-17 |
| R7 | **A dedicated reviewer for bigger work.** The lead of a ticket can name sparring partners who review all its MRs, a pool, or leave it to the next developer. Balto reports each mode separately. Abandoned agent-written MRs are tracked. | Meta WhatsCode; the team's own experience | Observational | UC-05, UC-22, UC-13 |
| R8 | **Protect reviewer attention more firmly:** a limit on open reviews per person, and MR size tracked for agent-written MRs even though size is solved today. | Google's DORA insight; Meta's volume numbers | Survey and self-report | UC-03, UC-05, UC-13 |
| R9 | **Keep fixed thresholds, no prediction.** | Meta, confirmed again in 2026 | Production data | Unchanged |
| R10 | **An agent's approval never counts as a person's**, and the accountable human never reviews their own agent's MR. | Google's Chromium policy; the two companies disagree, so Balto takes the cautious side | Policy | Constitution article 17 |

## What is still unknown

- Whether naming a reviewer and reminding the holder work as well for agent-written MRs as they did for human-written ones.
- How many defects escape when low-risk changes land without a person. Meta's comparison is not causal, and Google has published none.
- Whether a dedicated reviewer, here a sparring partner, beats taking the next free person. No controlled comparison exists. Balto reports both side by side (UC-13 A7).
- What agent-era volume does to review waiting time at Google. No number is published.
