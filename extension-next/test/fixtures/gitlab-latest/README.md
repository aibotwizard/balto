# GitLab, latest release

Recorded from gitlab.com on 22 November 2026, which runs GitLab's latest release (decision D28).

| File | Source |
|---|---|
| `mr-overview.html`, `mr-page.html` | Public pages of `gitlab-org/gitlab-runner`, trimmed to what the page states about itself |
| `mr-page-subpath.html` | Derived from `mr-page.html`, with the asset paths under `/gitlab` |
| `api/merge_requests.opened.json`, `api/merge_request.json`, `api/reviewers.json`, `api/approvals.json` | Recorded REST answers for MR 7900, unchanged |
| `api/merge_requests.merged.page1.json` | Recorded 22 November 2026: the first portion of `state=merged&updated_after=<90 days ago>&order_by=created_at&sort=asc&per_page=20`. GitLab answered `x-total: 475`, `x-next-page: 2`. It holds an MR with no `merged_at` (iid 1) and MRs merged long before the 90 days but updated since, which the history import must leave out. |
| `api/notes.json` | **Written by hand.** gitlab.com answers the notes API only to a signed-in user. The wording follows GitLab's system notes. Replace it with a recording from the team's GitLab. |

User records (`/api/v4/users/:id`, with the `bot` flag) and `/api/v4/version` also need a signed-in user; the tests fake them.
