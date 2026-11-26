# C4: Code

**Question:** what do the core types, rules, tables and folders look like?

Previous: [C3 components](c3-components.md) · [Architecture overview](README.md)

This level is kept only for the parts that must not drift: the domain model, the rule that decides the holder, the rule that names the reviewer, the public API, the tables and the folder layout. Everything else is best read in the code once it exists.

The backend is Go (one binary, `balto`, see [C3](c3-components.md)); the web app and the extension are TypeScript. Backend examples below are Go, and name the package that holds them; extension examples are TypeScript. The Go code is a port of the earlier TypeScript backend, still in progress (`ROADMAP.md`); parts not yet ported are marked planned.

## 1. Domain model

```mermaid
classDiagram
    class MergeRequest {
        +MrId id
        +ProjectId project
        +int gitlabIid
        +string title
        +MemberId accountableHuman
        +bool agentAuthored
        +bool urgent
        +Lane lane
        +string workType
        +int aiFindingsOpen
        +int aiCriticalDismissed
        +ReviewPlanId reviewPlan
        +MrState state
        +Holder holder
        +Url webUrl
        +Instant lastSeenAt
        +MemberId lastSeenBy
    }
    class TimelineInterval {
        +MrState state
        +Holder holder
        +Instant startedAt
        +Instant endedAt
        +Minutes workingMinutes
        +int round
    }
    class ReviewerAssignment {
        +MemberId reviewer
        +ReviewerRoute route
        +AssignmentCause cause
        +Instant assignedAt
        +Instant firstResponseAt
        +int handOffCount
    }
    class Commitment {
        +MemberId reviewer
        +Instant promisedFor
        +int round
    }
    class Team {
        +TeamId id
        +string name
        +string joinSecretHash
        +Instant joinLinkChangedAt
    }
    class Project {
        +ProjectId id
        +int gitlabProjectId
        +string name
        +bool archived
    }
    class Member {
        +MemberId id
        +string firstName
        +string lastName
        +AvatarId avatar
        +MemberRole role
        +MemberStatus status
        +string gitlabUsername
        +WorkingPattern pattern
        +bool atCapacity
        +ReviewWindow[] windows
    }
    class TimeOff {
        +MemberId member
        +Instant startsAt
        +Instant endsAt
    }
    class MemberToken {
        +string hash
        +MemberId member
        +Instant lastUsedAt
        +Instant revokedAt
    }
    class DeviceLink {
        +string hash
        +MemberId member
        +Instant expiresAt
        +Instant usedAt
    }
    class ReviewPlan {
        +ReviewPlanId id
        +ProjectId project
        +string jiraKey
        +string title
        +MemberId lead
        +ReviewMode mode
        +bool everyPartnerReviews
        +PlanMember[] people
        +PlanStatus status
    }
    class Agreement {
        +int version
        +Minutes responseTarget
        +Minutes escalationBuffer
        +int openReviewLimit
        +int sparringTicketLimit
        +int sparringHintLines
        +int dailyReminderCap
        +int authorOpenMrLimit
        +LocalTime digestTime
        +LocalTime preWeekendCheckTime
        +ProjectTarget[] projectResponseTargets
    }
    class Reminder {
        +ReminderStep step
        +MemberId recipient
        +Instant dueAt
        +ReminderStatus status
    }
    class RawEvent {
        +EventId id
        +EventSource source
        +MemberId reportedBy
        +ApiTokenId token
        +Instant gitlabUpdatedAt
        +Instant receivedAt
        +Json payload
    }
    class ApiToken {
        +ApiTokenId id
        +MemberId member
        +string name
        +TokenRight[] rights
        +Instant expiresAt
        +Instant lastUsedAt
        +Instant revokedAt
    }
    class AuditEntry {
        +string target
        +string action
        +string cause
        +Instant at
    }

    MergeRequest "1" --> "*" TimelineInterval : is split into
    MergeRequest "1" --> "*" ReviewerAssignment : has had
    MergeRequest "1" --> "*" RawEvent : is derived from
    MergeRequest "1" --> "*" Reminder : schedules
    ReviewerAssignment "1" --> "0..1" Commitment : may carry
    ReviewerAssignment "*" --> "1" Member : names
    Reminder "*" --> "1" Member : goes to
    Agreement "1" --> "*" MergeRequest : governs
    Team "1" --> "*" Member : has
    Member "1" --> "*" ApiToken : creates
    ApiToken "1" --> "*" RawEvent : sent
    Member "0..1" --> "0..1" Member : general sparring partner
    Team "1" --> "*" Project : tracks
    Member "1" --> "*" MemberToken : holds, one per device
    Member "1" --> "*" DeviceLink : makes
    Team "1" --> "*" Agreement : publishes
    Project "*" --> "*" Member : is allocated
    Project "1" --> "*" MergeRequest : contains
    Member "1" --> "*" TimeOff : takes
    ReviewPlan "0..1" --> "*" MergeRequest : applies to
    ReviewPlan "*" --> "1" Member : lead
    ReviewPlan "*" --> "*" Member : partners or pool
    class WorkType {
        +string label
        +bool promotedToLow
        +bool suspended
        +int dailyCap
        +TrackRecord record
    }
    class Verification {
        +MemberId verifier
        +Instant dueAt
        +VerificationResult result
    }
    WorkType "0..1" --> "*" MergeRequest : labels
    MergeRequest "1" --> "0..1" Verification : may get
```

### Core value types

The types live in `internal/domain/timeline` (state, holder, observation, actions), `internal/domain/clock` (instants, local dates and times, working patterns) and `internal/domain/core` (stored documents, the reviewer rule, review plans). String unions are typed string constants. The JSON names are the legacy TypeScript names, so the API answers keep their shapes.

```go
// internal/domain/timeline
type MrState string // draft, automated_checks, needs_reviewer, waiting_for_review, with_author,
                    // ready_to_merge, merged, awaiting_verification, closed

type HolderKind string
const (
	HolderAuthor     HolderKind = "author"     // the accountable human
	HolderReviewers  HolderKind = "reviewers"  // each pending approver; also the named verifier
	HolderAutomation HolderKind = "automation" // pipeline and AI reviewer
	HolderNobody     HolderKind = "nobody"     // an error state to remove
	HolderNone       HolderKind = "none"       // merged or closed: nobody's move
)
type Holder struct {
	Kind   HolderKind `json:"kind"`
	Person *Person    `json:"person,omitempty"` // for author
	People []Person   `json:"people,omitempty"` // for reviewers
}

type Lane string // standard, sensitive, low

// internal/domain/core
type MemberRole string   // admin, member
type MemberStatus string // active, removed
type TokenRight string   // sync, read

// The lead's choice of who reviews a ticket (UC-22): sparring, pool, anyone.
type ReviewMode string

// How the reviewer of an MR was chosen. Stored on the assignment and shown on the MR card:
// chosen_by_author, sparring_partner, pool, anyone, stand_in.
type ReviewerRoute string

// Assignment causes: author_chose, auto_assigned, handed_off, reassigned_by_author, taken, holder_went_away.
// Reminder steps: assigned, halfway, target_missed, buffer_passed, commitment_missed, author_stale,
// approved_stale, checks_unanswered, verification_due.

// internal/domain/clock
// Balto keeps one time: Bern, Switzerland. Every LocalDate and LocalTime is in this zone,
// and the app shows every date and time in it, whatever the device's zone.
const BaltoZone = "Europe/Zurich"

// The days a member works for this team and the hours on each, in Bern time.
type WorkingPattern map[Weekday]*DayHours // {from, to}
```

Availability is derived, not stored: Away comes from the calendar (time off or a non-working day), and only At capacity (`atCapacitySince`) is stored on the member.

## 2. The rule that decides the holder

The timeline engine (`internal/domain/timeline`) is pure. It receives a snapshot built from the MR's events and returns the state and holder. It reads no database, calls no network and takes the current time as an argument.

```go
func DeriveState(mr MrSnapshot) Derived            // Derived{State, Holder}

// Replays an MR's events (observations and Balto actions), with the working hours of the
// people involved, into intervals, rounds, commitments, hand-offs and the current state.
func BuildTimeline(input ReplayInput) ReplayResult
```

`DeriveState` checks the conditions below in order. The first that matches decides.

| # | Condition | State | Holder |
|---|---|---|---|
| 1 | The MR is merged in the Low lane and its verification is still open | `awaiting_verification` | the named verifier |
| 2 | The MR is merged | `merged` | none |
| 3 | The MR is closed | `closed` | none |
| 4 | The MR is a draft | `draft` | author |
| 5 | The latest pipeline is running, or the AI review is running and within its time limit | `automated_checks` | automation |
| 6 | The pipeline failed, the MR has a merge conflict, an AI finding is open, or the evidence block is missing | `with_author` | author |
| 7 | The lane is Low | `ready_to_merge` | author |
| 8 | Balto has named no reviewer and GitLab shows none | `needs_reviewer` | nobody |
| 9 | A reviewer requested changes or submitted comments, and the author has not handed back since | `with_author` | author |
| 10 | Every required approval is given | `ready_to_merge` | author |
| 11 | Otherwise | `waiting_for_review` | every reviewer whose approval is still required |

Notes on the rule:

- **"Author" always means the accountable human.** For an MR opened by a service account it is the MR's assignee. With no assignee, the holder is `nobody` and the MR is listed under "Needs owner" (UC-04 E5).
- **Row 9 uses GitLab's reviewer state.** `requested_changes` and `reviewed` pass the MR to the author. `review_started` does not: the reviewer still holds it (UC-06 A3).
- **Handing back** is a re-request of review seen in GitLab, or the "Hand back" action in Balto, which is stored as an event of its own.
- **The named reviewer** is whoever was named last. Balto's assignment holds until GitLab shows another individual reviewer; then GitLab's wins (UC-05 E2). An `assign_reviewer` action that comes after GitLab showed its reviewers, a take-over (UC-06 A5), stands until GitLab's reviewer field changes to other people. An observation that shows the same reviewer field again changes nothing.
- **A commitment and a hand-off are actions the engine reads** (UC-07). `commit` is a response and leaves the holder as it is. `hand_off` is a response of the one who hands off, and replaces them among the named reviewers by the person they confirmed, or by nobody, which returns the MR to `needs_reviewer`. Like a take-over, it stands over GitLab's reviewer field until that field changes. The engine reports `commitments` (each with its round) and `handOffs`. A `snooze` is stored as an action too, private to its member, and the engine does not read it.
- **A started review** (`review_started`) is reported by the engine as `reviewStarted`, the named reviewers who began and have not submitted. It is not a response (UC-06 A3).
- **Times come from GitLab where it records them.** Each observation carries the MR's activity with GitLab's time for every step: marked ready, review requested, approved, merged. The engine places a step at that time, so a change seen hours later still lands at the right place on the timeline. Where GitLab shows no time, the engine uses the time the observation was received.
- **Observations a team has excluded are skipped** (UC-23 E5). The events stay stored; the engine is given the list of exclusions as input.
- **A push that resets approvals** makes row 10 false again, so the MR returns to the approvers through row 11 (UC-10 E1).
- A new interval starts whenever the state or the holder changes. A new round starts on each hand-back.
- **Rows 5 and 6 are why no person is asked before the author has answered the machine** (constitution article 20). An MR marked urgent skips the AI parts of both rows (UC-16 A3).
- **Row 7 uses the lane computed by the lanes component.** The engine receives the lane as input; it does not compute it. Before Phase 3 the lane is always Standard, so rows 1 and 7 never match.
- An AI finding counts as open while its thread in GitLab is unresolved. The engine sees counts only.

### How the clocks are computed

The clock (`internal/domain/clock`) is pure. It reads every working pattern, holiday and review window in Bern time (`BaltoZone`), and follows Bern's daylight-saving changes. The calendar component (`internal/app/calendar.go`) reads each member's working pattern, time off and the team's holidays from the store and hands them to the clock as data. A new or changed calendar entry therefore changes the clocks the same way a replay does.

```go
// internal/domain/clock. Built by the calendar component, consumed by the clock and the timeline
// engine. Every value is in Bern time (BaltoZone). There is no per-member zone.
type WorkingHours struct {
	Pattern         WorkingPattern   // in force now, and on every day not covered by an earlier pattern
	EarlierPatterns []EarlierPattern // each replaced pattern with the day it stopped applying
	TimeOff         []TimeRange
	TeamHolidays    []LocalDate
	ReviewWindows   []LocalTime
}
type WorkingHoursLookup func(member string) WorkingHours

type WorkingClock interface {
	// Working minutes a member accrues between two instants.
	WorkingMinutesBetween(member string, from, to Instant) float64
	// The instant at which a member will have accrued the given working minutes.
	InstantAfter(member string, from Instant, minutes float64) Instant
	// The member's next working moment, honouring review windows unless urgent.
	NextDeliveryMoment(member string, from Instant, urgent bool) Instant
	IsWorkingAt(member string, at Instant) bool
}

func CreateWorkingClock(lookup WorkingHoursLookup) WorkingClock
```

| Measure | Definition |
|---|---|
| First-response time | Working minutes from the start of a `waiting_for_review` interval to the reviewer's first response: a submitted review, an approval, a request for changes, a commitment, or a hand-off. |
| Time in review | Sum of working minutes over all `waiting_for_review` intervals of the MR, across rounds and reviewers. Commitments and hand-offs do not reset it. |
| Unowned time | Working minutes in `needs_reviewer`, counted in the author's hours. |
| Reminder due time | `InstantAfter(holder, intervalStart, target)`, then moved to `NextDeliveryMoment`. |

## 3. The rule that names the reviewer

Assignment is a pure function over data it is given: the MR, the review plan that applies to it, and the candidates with their calendar and load. It is not a recommender and nothing in it is random (decision D15). It lives in `internal/domain/core/choose_reviewers.go`.

```go
type Candidate struct {
	Member                          MemberId
	GitlabUsernameKnown             bool
	FlaggedCannotApprove            bool           // said so with a "wrong person" hand-off in this project
	AtCapacity                      bool
	OpenReviews                     int
	OpenReviewsOnThisTicket         int
	AssignedToday                   int            // reviews assigned in the member's current working day
	AssignedLastFiveWorkingDays     int
	LastAssignedAt                  *clock.Instant
	WorkingMinutesBeforeNextTimeOff float64        // from the working clock; +Inf with no time off planned
	OffUntil                        *clock.Instant // set while on time off or a non-working day
	WorkingNow                      bool           // inside their working hours at this moment (UC-05 A4)
}

// mr: the accountable human, GitLab's reviewers, and who is excluded from this MR.
// plan: the MR's own plan, else its ticket's, else the lead's general sparring partner as a plan, else nil.
// candidates: members allocated to the MR's project.
// Returns nil when nobody is eligible.
func ChooseReviewers(mr AssignableMr, plan *ReviewPlan, candidates []Candidate,
	agreement AssignmentRules, now clock.Instant) *Choice // Choice{Reviewers, Route, Picks}
```

The conditions are checked in order. The first that matches decides.

| # | Condition | Reviewers | Route |
|---|---|---|---|
| 1 | The author already set an individual reviewer in GitLab | that person | `chosen_by_author` |
| 2 | Mode Sparring, every partner reviews, and at least one accepted partner is available | all available partners | `sparring_partner` |
| 3 | Mode Sparring, and at least one accepted partner is available | the available partner with the fewest open reviews on this ticket, then the one assigned longest ago | `sparring_partner` |
| 4 | Mode Pool, and at least one pool member is eligible | the next developer among the pool | `pool` |
| 5 | Mode Sparring or Pool, and rows 2–4 found nobody | the next developer among the project's members | `stand_in` |
| 6 | Mode Anyone, or no plan | the next developer among the project's members | `anyone` |

A sparring partner is **available** when they are working, or back within the response target. At capacity and the limit of open reviews do not apply to them (UC-05 A8).

A candidate is **eligible** as next developer when all of these hold:

- they are allocated to the MR's project, their GitLab username is known, and they are not flagged as unable to approve there
- they are not the author or the accountable human, and were not excluded from this MR by a "wrong person" hand-off
- they are not off, and they have at least the response target of working time left before their next time off
- they are not At capacity and are below the limit of open reviews

**The next developer** is the eligible candidate that comes first in this order:

1. fewest `assignedToday`
2. fewest `assignedLastFiveWorkingDays`
3. oldest `lastAssignedAt`, with someone never assigned first
4. lowest member ID

Among those tied on steps 1 and 2, someone working right now is preferred over someone who starts later (UC-05 A4).

Notes on the rule:

- **Assigned reviews are counted, not finished ones.** Counting finished reviews would give more work to whoever reviews fastest.
- **An MR belongs to a ticket** when it carries the ticket's Jira key, is stacked on an MR of the ticket, or was attached by the lead. The review plans component decides this and hands the plan to the function.
- **In the Sensitive lane** the function is called twice: once as above, and once as row 6 with the first reviewers excluded, so the second approval is independent (UC-05 A6).
- When the function returns `nil`, the MR stays in `needs_reviewer` (UC-05 E1).
- The result carries enough to explain the pick on the MR card, for example "Ben: 0 reviews today, 3 this week": `picks` holds the load each pick was made on.
- **A sparring partner is "back within the response target"** when their return is no further away than the target, counted on the wall clock. The function has no working clock, and a partner who is off over a weekend then gets a stand-in only if someone else is working.
- **As built (T1.4; in Go `internal/app/name_reviewer.go`, being ported).** The naming code gathers the candidates, calls the function and records the outcome: an `assign_reviewer` event for the timeline engine, the assignment, and the audit entry, in one transaction. An MR that needs a reviewer carries the moment it is due (`assignDueAt`, five minutes after the wait began); the worker asks every minute for the MRs that are due. The plan comes from the review plans component (T1.5).
- **As built (T1.5; in Go the plan rules in `internal/domain/core` and `internal/app/plans.go`, being ported).** The plan rules are pure: it finds the plan of an MR (its own, else its ticket's by attachment, Jira key or a stack of at most five open MRs, else the lead's general sparring partner) and turns it into the plan the function reads. A Sparring plan with no accepted partner, and a pool with fewer than two people still allocated to the project, are handed over as no plan, so the MR goes as Anyone (UC-22 A2, E3). `plans.go` stores and changes plans. With every partner reviewing, one `assign_reviewer` event names the first partner and lists the others in `others`; each gets an assignment. **Open, for the team:** `deriveState` row 10 still follows GitLab's count of approvals, so such an MR is "ready to merge" when GitLab says so, not when every partner has approved (UC-22 A9).

## 4. The public API and the adapters

### The public API

All MR data enters Balto through this API. The browser extension is its first caller; any other application can call it with a member's token (UC-23 A2). It is described in `api/openapi.yaml`, from which the extension's and the app's clients are generated.

| Method and path | Right | Purpose |
|---|---|---|
| `GET /api/v1/me` | any | Whose token this is, the team, its GitLab and Jira addresses, the tracked projects, the AI reviewer's account name |
| `PUT /api/v1/team/addresses` | Sync, admin's token only | Set the base addresses of the team's GitLab and Jira (UC-01). From a member who is not an admin it is stored as a proposal. |
| `POST /api/v1/projects` | Sync | Track a GitLab project (UC-21) |
| `POST /api/v1/observations` | Sync | One or many MR observations. With `complete: true` and a project, the batch is the full set of that project's open MRs. The answer says what Balto now shows for each MR and which MRs it wants looked at. |
| `GET /api/v1/fresh-looks` | Sync | The MRs for which Balto wants a fresh look (UC-24 A4) |
| `POST /api/v1/tickets` | Sync | Ticket details read from a Jira page (UC-14) |
| `GET /api/v1/merge-requests?url=…` | Read | One MR as Balto sees it: state, holder, named reviewer, time left, review plan, last seen, and the actions this member may take. Used by the panel. |
| `GET /api/v1/panel?url=…` | Read | Everything the Balto panel shows to this member (UC-25): the MR as above, since when its holder has held it, the review plan as one line, the choice of who reviews when this member may make it (candidates by GitLab username, what it starts with, and whether saving plans the ticket or this MR only), the reviewer's options when this member holds the review, and whom to set as reviewer in GitLab. As built, T1.14. |
| `PUT /api/v1/review-plans` | Sync | Create or change the review plan of a ticket or of one MR: mode, people, MR link, Jira key and link (UC-22, UC-25) |
| `POST /api/v1/merge-requests/{id}/actions` | Sync | The member's own actions from the panel: commit to a time, hand off, hand back |

```ts
// What a browser saw of one MR at one moment. Metadata only.
type MrObservation = {
  gitlabUrl: Url;                  // must equal the team's GitLab base address
  projectPath: string;             // must be a tracked project
  iid: number;
  webUrl: Url;
  title: string;
  state: 'opened' | 'merged' | 'closed';
  draft: boolean;
  author: GitLabUserRef;
  assignees: GitLabUserRef[];
  reviewers: { user: GitLabUserRef; state: ReviewState }[];
  approvedBy: GitLabUserRef[];
  approvalsStillRequired: number | null;
  pipeline: 'none' | 'running' | 'success' | 'failed';
  hasConflicts: boolean;
  labels: string[];
  sourceBranch: string;
  targetBranch: string;
  changedLines: number | null;
  changedPaths: string[] | null;   // paths only, used by lanes in Phase 3
  jiraKeys: string[];
  jiraUrl: Url | null;
  aiFindings: { open: number; answered: number; criticalDismissed: number } | null;
  hasEvidenceBlock: boolean;
  activity: { kind: ActivityKind; actor: GitLabUserRef; at: Instant }[];
  gitlabUpdatedAt: Instant;
  trigger: 'overview' | 'page_open' | 'click' | 'background' | 'fresh_look' | 'history_import';
  readerVersion: string;
  gitlabVersion: string | null;
};

type GitLabUserRef = { username: string; name: string; isBot: boolean };
type ReviewState = 'unreviewed' | 'review_started' | 'reviewed' | 'requested_changes' | 'approved';
type ActivityKind =
  | 'marked_ready' | 'marked_draft' | 'review_requested' | 'review_submitted'
  | 'changes_requested' | 'approved' | 'approval_removed' | 'pushed'
  | 'commented' | 'merged' | 'closed' | 'reopened';
```

Rules for the public API:

- **Token in the `Authorization` header.** The token decides the member and the team. Nothing in the body can name another member as sender.
- **Idempotent.** The intake builds a key from the MR's identity, `gitlabUpdatedAt` and the observed fields. An observation with a known key only updates "last seen".
- **Closed schema.** Unknown fields are refused, so that no description, comment or diff can be sent along by mistake. There is no field for any of them.
- **Scoped.** An observation for another GitLab address or an untracked project is refused.
- **Rate-limited per token**, with the wait stated in the answer.
- **Versioned.** A change that breaks callers gets a new version path. The extension states its version on every call, and the API can tell an old extension to update.
- **Separate from the app API.** The web app calls `/api/app` with a member token (`bm_…`) that an API token (`balto_…`) cannot replace: team settings, tokens, the calendar, Insights.

### Base addresses

GitLab and Jira are self-hosted, so their addresses are data, not configuration baked into a build.

```ts
// Scheme, host, optional port, optional sub-path. No trailing slash, no page path.
// "https://gitlab.company.com"  "https://dev.company.com:8443/gitlab"
type BaseAddress = string;

// In the extension: from the page the user is on. Returns null when the page is neither.
// GitLab: og:site_name "GitLab" and body[data-page]; the sub-path from its own /assets/ links.
// Jira: meta application-name "JIRA", ajs-base-url and its version.
function detectInstallation(page: Document, location: URL):
  { kind: 'gitlab' | 'jira'; base: BaseAddress; version: string | null;
    projectPath: string | null; pageType: string | null } | null;

// In the backend (internal/app/teams.go), one normal form, so that two spellings of one address
// compare equal: normaliseBaseAddress(input) returns the address or the error
// 'malformed' | 'no_scheme' | 'has_page_path'.
```

- `detectInstallation` decides from what the page states about itself, never from the host name, because a self-hosted address can be anything.
- A project is identified by the team's GitLab base address plus the project's path. An MR's link must start with that base address or the observation is refused.
- The extension requests Chrome's access for exactly `base + "/*"`.

### Adapters

Only these interfaces let the backend reach something outside its process. There is none for GitLab, Jira, mail or an identity provider, and `internal/archtest` fails the build if a package imports such a client.

```go
// internal/store: every read and write of data (section 5).
type Store interface {
	Reader
	Writer
	InTx(ctx context.Context, fn func(ctx context.Context, tx Tx) error) error
}

// internal/app/deps.go: implemented by the inbox and Web Push (T1.11), and by chat (Phase 2).
// Only the dispatcher calls it.
type NotificationChannel interface {
	Name() string
	Send(ctx context.Context, memberID string, message NotificationMessage) (DeliveryResult, error)
}
```

Until T1.11 `Deps.Channels` is empty: a notification is stored and waits for the inbox and Web Push.

### The extension's readers

Inside the extension, only the readers know GitLab's pages. They implement one interface, so a GitLab upgrade changes the readers and nothing else.

```ts
interface GitLabReader {
  gitlabVersion(): Promise<string | null>;
  // Every open MR of the project; complete only when all were read (UC-24 E6).
  readOverview(projectPath: string, options?: { reuse?; onProgress? }): Promise<{ observations: MrObservation[]; complete: boolean; failures } | ReaderFailure>;
  readMergeRequest(projectPath: string, iid: number, trigger: Trigger): Promise<MrObservation | ReaderFailure>;
  // One portion of the MRs merged since a moment, oldest first, for the history import (UC-01 step 8).
  listMerged(projectPath: string, since: string, page: number): Promise<{ iids: number[]; total: number | null; nextPage: number | null } | ReaderFailure>;
  currentUser(): Promise<GitLabUserRef | null>;                      // who is signed in to GitLab
  // UC-25 step 7 is not part of this interface: `setReviewerInGitLab` (content/readers/set_reviewer.ts) runs in the page, only after the member's click.
  // Deliberately absent: approve, merge, close, comment, push.
}

type ReaderFailure = { kind: 'not_signed_in' | 'not_visible' | 'reader_out_of_date' | 'gitlab_unavailable'; detail: string };
```

A reader returns `reader_out_of_date` when it cannot find a field it needs. It never fills a field with a guess. The readers take MR data from GitLab's own REST interface (`/api/v4`), called with the member's signed-in session and no token of their own, and take from the page only what it states about itself: that it is GitLab, its base address and the project. Decided on 22 November 2026 (D28). Only `GET` requests are made; the one write is `setReviewer`, after the member's click.

**The one write, as built (T1.14).** `setReviewerInGitLab` runs in the content script on the MR page, not in the service worker: a request from the page is GitLab's own origin, carries the member's session, and is accepted with the CSRF token the page states in `meta[name="csrf-token"]`. It looks the person up (`GET /api/v4/users?username=`), reads the MR's reviewers, and sends `PUT /api/v4/projects/:id/merge_requests/:iid` with `reviewer_ids`: the reviewers GitLab already shows plus the named one. Nothing else is ever written, and no token of Balto's is part of it. Afterwards the service worker reads the MR again and the panel shows what GitLab shows. **Not yet run against a signed-in GitLab.**

### The extension's panel and click listeners (T1.14)

- **One content script,** `content/panel.js`, bundled by esbuild from `content/panel/`, `content/clicks/` and the two page readers. It is registered at run time (`chrome.scripting.registerContentScripts`) for the team's GitLab address once the member allowed Balto there; the manifest still names no address and has no `content_scripts`.
- **The panel never calls Balto and never holds the token.** It sends the background one of five messages (`panel`, `panel_plan`, `panel_action`, `panel_clicked`, `panel_prefs`) and draws the `PanelState` it gets back. The background accepts them only from a content script in a tab, takes the page's address from Chrome (`sender.url`) and never from the message, and answers only for an MR page of a tracked project.
- **A click is not a result.** `content/readers/gitlab_controls.ts` tells which of GitLab's own controls change an MR. A click on one sends `panel_clicked` and nothing about the MR. The scheduler then reads the MR again after 1, 2, 3, 5, 8 and 13 seconds until it differs from the last read, and sends that observation with the trigger `click`. If it never differs, nothing is sent (UC-25 E1). Balto works an observation a moment after it arrives, so the panel asks for its view again 2, 6 and 15 seconds after a click.
- **The panel's view is a function** of the state and of what the member has open (`content/panel/view.ts`), drawn into a closed shadow root. Its words are in `words.ts`. It has no control that approves, merges or comments.

The reader runs in the background service worker, not in the page: `fetch(base + path, { credentials: 'include' })` on the team's address only, which Chrome allows with the member's session once the member has allowed Balto there. Checked in Chromium on 22 November 2026: the request carries the site's `SameSite=Lax` and `Strict` cookies. Calls to Balto go to the Balto address the member set, with `credentials: 'omit'`, so GitLab never sees the token and Balto never sees a GitLab cookie.

### The extension's sync

- **Still the same (UC-24 A8).** For each MR, `background/sync/outbox.ts` remembers the fingerprint of the observation last sent in full and accepted. The fingerprint is the first 32 hex digits of the SHA-256 of the observation without `trigger`, `readerVersion` and `gitlabVersion`, in canonical JSON with keys in code-point order. The backend's dedupe key uses the same fingerprint (`internal/app/intake.go`), and `api/fixtures/fingerprint-vector.json` holds one value both sides test. An identical read goes in `stillTheSame`; Balto answers `unchanged` when it holds a raw event with that fingerprint, and `send_in_full` otherwise, and then the extension sends it in full at once.
- **Kept while Balto is out of reach (E3).** On a network failure, a 5xx or a 429, the latest observation of each MR is kept in `chrome.storage.local`. An older one never replaces a newer one. The 24 hours run from when that state was first kept, and failed retries do not extend them. Each minute what is kept is sent again, through the guard again.
- **Portions.** At most 200 observations and 200 "still the same" per request, as the contract allows. A snapshot is marked complete only when it fits in one request and nothing was dropped.
- **Scheduler (`background/scheduler/`).** `balto.minute` every minute: what was kept, fresh looks, MR tabs not read for five minutes, the history import. `balto.refresh` every ten minutes: the open MRs of every tracked project, unless the member switched it off. A tab on the team's GitLab is read when it finishes loading and when it is shown again, unless it was read in the last minute. A job still running is not started again.
- **History import (`scheduler/history.ts`).** Twenty merged MRs per portion, listed oldest first by creation, `updated_after` 90 days ago, keeping only those merged in the 90 days. Each portion is sent with `historyImport: { projectPath, read, total, done }`. Its place is kept in `chrome.storage.local` and advances only after Balto accepted the portion. Ten portions per run; the minute alarm continues it. A project the member cannot see (`not_visible`) is marked done and not tried again.

## 5. Data

### One table of documents

Balto keeps every record as a JSON document in one table of one SQLite file, `<data>/balto.db` (plan decision P1). The application layer sees documents in collections through the store port; the SQLite store implements it. The schema is `internal/store/sqlite/migrations/0001_init.sql`:

```sql
-- Balto keeps every record as a JSON document in one table (plan decision P1). The team is
-- extracted into a column so that every team's data can be found and checked by one index.
CREATE TABLE docs (
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data)),
  team_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.teamId')) VIRTUAL,
  PRIMARY KEY (collection, id)
) STRICT;

CREATE INDEX docs_team ON docs (collection, team_id);
CREATE INDEX docs_merge_request ON docs (collection, json_extract(data, '$.mergeRequestId'));
CREATE INDEX docs_member ON docs (collection, json_extract(data, '$.memberId'));

-- Raw events (observations) and audit entries are append-only (constitution article 9, rule 6).
CREATE TRIGGER docs_append_only_update BEFORE UPDATE ON docs
WHEN OLD.collection IN ('rawEvents', 'auditEntries')
BEGIN
  SELECT RAISE(ABORT, 'append-only document');
END;

CREATE TRIGGER docs_append_only_delete BEFORE DELETE ON docs
WHEN OLD.collection IN ('rawEvents', 'auditEntries')
BEGIN
  SELECT RAISE(ABORT, 'append-only document');
END;

-- One worker sends at a time, even with two processes on one file (ROADMAP section 3.6).
CREATE TABLE worker_lease (
  name TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
```

The store port, `internal/store/store.go`:

```go
type Op string // "==", "<", "<=", ">", ">=", "array-contains"
type Filter struct { Field string; Op Op; Value any } // Value: string, a number, bool or nil
type QueryOptions struct { OrderBy string; Desc bool; Limit int }
var ErrAlreadyExists = errors.New("already exists") // Create of an existing id
var ErrNotFound = errors.New("not found")           // Update of a missing document

type Reader interface {
	GetRaw(ctx context.Context, collection, id string) (json.RawMessage, bool, error)
	QueryRaw(ctx context.Context, collection string, filters []Filter, opts QueryOptions) ([]Row, error)
}
type Writer interface {
	Create(ctx context.Context, collection, id string, doc any) error           // ErrAlreadyExists
	Set(ctx context.Context, collection, id string, doc any) error
	Update(ctx context.Context, collection, id string, patch map[string]any) error // shallow merge; ErrNotFound
	Delete(ctx context.Context, collection, id string) error
}
type Tx interface { Reader; Writer }
type Store interface { Reader; Writer; InTx(ctx context.Context, fn func(ctx context.Context, tx Tx) error) error }

func Get[T any](ctx context.Context, r Reader, collection, id string) (*T, error) // nil, nil when absent
func Query[T any](ctx context.Context, r Reader, collection string, filters []Filter, opts ...QueryOptions) ([]T, error)
```

How the SQLite store works:

- **Opening.** `sqlite.Open` uses `modernc.org/sqlite` (pure Go, no cgo) with `journal_mode(WAL)`, `busy_timeout(10000)`, `foreign_keys(ON)` and `synchronous(NORMAL)`. One write connection (`SetMaxOpenConns(1)`, transactions start with `BEGIN IMMEDIATE`) and a separate read-only pool of four. Writers queue instead of failing with `SQLITE_BUSY`.
- **Queries.** A filter becomes `json_extract(data, '$.field')` with the operator; `array-contains` searches a JSON array. Ordering by a field drops the documents that lack it, as the legacy store did.
- **Transactions.** `InTx` runs the function on one transaction; inside it every write goes through `tx`. Any error rolls back every write.
- **Migrations.** Numbered `.sql` files under `migrations/`, embedded in the binary, applied in order at start-up (`balto serve`, `balto migrate`) and recorded, each in its own transaction. Forward only.
- **Backups.** `DB.Backup` runs `VACUUM INTO <file>`, a consistent copy that is safe while Balto serves. `balto backup <file>` calls it.
- **Worker lease.** `DB.TakeLease(ctx, "worker", holder, now, 2*time.Minute)` takes the row when it is free or expired, or keeps it for its holder. A run of the worker that does not get it does nothing.

### Collections

Each collection holds documents of one Go type in `internal/domain/core/model.go`, with JSON names as in the legacy TypeScript model. Every document that belongs to a team carries `teamId`, which the `team_id` column extracts.

| Collection | Document | ID | Notes |
|---|---|---|---|
| `teams` | `TeamDoc` | random | Name, GitLab and Jira base addresses, AI reviewer account, who may add projects, address proposal, `version` (raised on every change open screens should pick up), `joinSecretHash`, `joinLinkChangedAt` |
| `members` | `MemberDoc` | random | First and last name, role, status `active` or `removed`, GitLab username, project IDs, `avatarId`, working pattern and earlier patterns, review windows, At capacity, general sparring partner, extension's last report |
| `memberTokens` | `MemberTokenDoc` | hash of the `bm_` token | `teamId`, `memberId`, created, last used, revoked |
| `deviceLinks` | `DeviceLinkDoc` | hash of the link's secret | `teamId`, `memberId`, created, `expiresAt` (15 minutes), `usedAt` |
| `avatars` | `AvatarDoc` | random, unguessable | `teamId`, `memberId`, `mime`, `data` (base64), `sha256`, created |
| `apiTokens` | `ApiTokenDoc` | hash of the `balto_` token | Name, rights, expiry, last used, revoked |
| `tokenExclusions` | `TokenExclusionDoc` | random | A token's observations after a moment, set aside |
| `projects` | `ProjectDoc` | random | GitLab path, name, archived, response target override, history import progress |
| `projectKeys` | key document | GitLab address and path | One team per GitLab project |
| `mergeRequests` | `MergeRequestDoc` | random | Derived state, holder, timeline, last seen, assignment due time, reminder hold |
| `rawEvents` | `RawEventDoc` | dedupe key | Append-only. Observations and Balto's actions, each with its sender and token |
| `freshLooks` | `FreshLookDoc` | random | MRs Balto wants seen again |
| `readerReports` | `ReaderReportDoc` | random | "Reader out of date" reports |
| `auditEntries` | `AuditDoc` | random | Append-only |
| `connectRequests` | | random | One-step connection of the extension |
| `timeOff` | `TimeOffDoc` | random | With the private reason |
| `teamHolidays` | `TeamHolidayDoc` | team and day | One holiday per day |
| `agreementVersions` | `AgreementVersionDoc` | team and version; the draft is team and `draft` | |
| `reviewerAssignments` | `ReviewerAssignmentDoc` | MR and member | One assignment of an MR to a person |
| `reviewPlans` | `ReviewPlanDoc` | random | People of the plan as a list on the document |
| `reviewPlanKeys` | key document | `<project>:<jira key>`, or `mr:<id>` | One active plan per ticket, one plan per MR |
| `reminders` | `ReminderDoc` | MR and reminder key | The ladder's job queue |
| `notifications` | `NotificationDoc` | the reminder's | One notification per reminder |

The legacy collections `inviteLinks`, `sessions`, `signInCodes` and `memberEmails` do not exist in the Go version.

### The logical model

The diagram shows the documents as entities and the references between them. Every reference is a document ID.

```mermaid
erDiagram
    TEAM ||--o{ MEMBER : has
    TEAM ||--o{ PROJECT : tracks
    TEAM ||--o{ AGREEMENT_VERSION : publishes
    TEAM ||--o{ TEAM_HOLIDAY : observes
    MEMBER ||--o{ MEMBER_TOKEN : holds
    MEMBER ||--o{ DEVICE_LINK : makes
    MEMBER ||--o| AVATAR : shows
    PROJECT }o--o{ MEMBER : allocates
    MEMBER ||--o{ TIME_OFF : takes
    PROJECT ||--o{ REVIEW_PLAN : hosts
    MEMBER ||--o{ REVIEW_PLAN : leads
    REVIEW_PLAN ||--o{ MERGE_REQUEST : applies_to
    PROJECT ||--o{ MERGE_REQUEST : contains
    MERGE_REQUEST ||--o{ RAW_EVENT : receives
    MEMBER ||--o{ API_TOKEN : creates
    API_TOKEN ||--o{ RAW_EVENT : sent
    API_TOKEN ||--o{ TOKEN_EXCLUSION : may_have
    MERGE_REQUEST ||--o{ FRESH_LOOK : wants
    MERGE_REQUEST ||--o{ REVIEWER_ASSIGNMENT : has
    MERGE_REQUEST ||--o{ REMINDER : schedules
    MEMBER ||--o{ REVIEWER_ASSIGNMENT : reviews
    REMINDER ||--o| NOTIFICATION : produces

    TEAM {
        text id PK
        text name
        text gitlabUrl
        text jiraUrl
        text aiReviewerUsername
        text whoMayAddProjects
        text joinSecretHash
        text joinLinkChangedAt
        int version
        text createdAt
    }
    MEMBER {
        text id PK
        text teamId FK
        text firstName
        text lastName
        text role
        text status
        text gitlabUsername
        json projectIds
        text avatarId FK
        json workingPattern
        json earlierPatterns
        json reviewWindows
        text atCapacitySince
        json generalPartner
        text extensionLastReportAt
    }
    MEMBER_TOKEN {
        text id PK "hash of the token"
        text teamId FK
        text memberId FK
        text createdAt
        text lastUsedAt
        text revokedAt
    }
    DEVICE_LINK {
        text id PK "hash of the secret"
        text teamId FK
        text memberId FK
        text expiresAt
        text usedAt
    }
    AVATAR {
        text id PK
        text teamId FK
        text memberId FK
        text mime
        text data "base64"
        text sha256
    }
    API_TOKEN {
        text id PK "hash of the token"
        text teamId FK
        text memberId FK
        text name
        json rights
        text expiresAt
        text lastUsedAt
        text revokedAt
    }
    RAW_EVENT {
        text id PK "dedupe key"
        text teamId FK
        text mergeRequestId FK
        text source
        text reportedBy FK
        text apiTokenId FK
        text receivedAt
        json payload
    }
```

The other entities keep the fields the legacy model gave them: `PROJECT`, `MERGE_REQUEST`, `TIME_OFF`, `TEAM_HOLIDAY`, `REVIEW_PLAN`, `REVIEWER_ASSIGNMENT`, `REMINDER`, `NOTIFICATION`, `FRESH_LOOK`, `TOKEN_EXCLUSION`, `AGREEMENT_VERSION` and `AUDIT_ENTRY`. Their Go types in `model.go` are the reference.

### Rules for the data

- **Times are ISO 8601 strings in UTC with milliseconds**, `2006-01-02T15:04:05.000Z`, as JavaScript's `toISOString()` writes them. They compare and sort as text. Local dates are `YYYY-MM-DD` and local times `HH:MM`, both in Bern time. No document stores a time zone.
- **`rawEvents` and `auditEntries` are append-only.** The triggers abort any update or delete, so not even a bug can change them. A store test proves it. An observation that changes nothing only moves the MR's `lastSeenAt` and is not stored again; a "still the same" is accepted only when a raw event with that fingerprint exists (section 4).
- **Excluding a leaked token's observations** adds a `tokenExclusions` document. The events stay, and the timeline engine skips them on the next rebuild.
- **Hashes only for secrets.** `memberTokens`, `deviceLinks` and `apiTokens` are keyed by the HMAC-SHA-256 of the secret with the server's pepper (`platform.HashSecret`); the team holds only `joinSecretHash`. No secret, password, or proof of anything is stored in clear. The pepper is a file beside the database, not in it, so a copy of the database alone does not let anyone test guesses.
- **Every query is scoped to a team.** Every team-owned document carries `teamId`, and the application layer filters on the caller's team, which it takes from the token.
- **Uniqueness by key documents.** What must be unique (one team per GitLab project, one active plan per ticket) has a key document whose ID is the key, created in the same transaction as the document. A member's name is checked unique among the team's active members in the same transaction as the join.
- **Derived data can be rebuilt.** An MR's state, holder and timeline are derived and can be rebuilt from `rawEvents`.
- **Metadata only.** No document holds a diff, file content, comment text or description text (constitution article 12). AI findings are counts.
- **A removed member keeps their document**, with status `removed`, because timelines refer to it. Their member tokens and API tokens are revoked.
- **The reason for time off** is returned only to its owner. Entries of one member never overlap.
- **Avatars** are at most 64 KB, PNG, JPEG or WebP by their first bytes, and served at `GET /avatars/<id>` with `Cache-Control: public, max-age=31536000, immutable`.
- **A change of document shape** is a new migration, or code that reads both shapes. Nothing is changed by hand in the file.

## 6. Folder layout

```text
balto/
├── AGENTS.md
├── ROADMAP.md                 the port from the earlier version, phase by phase
├── go.mod                     module balto, go 1.25, one require: modernc.org/sqlite
├── docs/                      mission, constitution, use cases, architecture, self-hosting, plan
├── api/                       OpenAPI contract: public API and app API, the source for the clients and the Go validator
├── cmd/
│   └── balto/main.go          balto serve | migrate | backup <file> | health | version; flags with BALTO_* fallbacks;
│                              wiring; the pepper file; the worker goroutine with its lease; graceful shutdown
├── internal/
│   ├── domain/                PURE: no I/O, no clock reads, no database
│   │   ├── clock/             the working clock in Bern time (clock.go, zone.go, types.go)
│   │   ├── timeline/          DeriveState, BuildTimeline, the observation and action types
│   │   └── core/              documents and collection names (model.go), Refused, ChooseReviewers,
│   │                          the reminder ladder, agreement and plan rules, take, respond and author
│   │                          rules, the reviewer to set in GitLab, calendar days, percentiles
│   ├── app/                   the application layer, one package, one file per legacy module:
│   │                          deps.go, audit.go, throttle.go, worker.go (built); access.go, teams.go,
│   │                          tokens.go, roster.go, agreement.go, calendar.go, review_load.go, freshness.go,
│   │                          intake.go, process.go, by_hand.go, schedule.go, plans.go, name_reviewer.go,
│   │                          take_over.go, review_actions.go, author_actions.go, dispatcher.go,
│   │                          messages.go, baseline.go, views.go (being ported)
│   ├── store/
│   │   ├── store.go           the store port: Reader, Writer, Tx, Store, Filter, Get, Query
│   │   └── sqlite/            Open, migrations/ (embedded), the store over SQLite, Backup, TakeLease
│   ├── contract/              schemas.json and routes.json (generated from api/openapi.yaml by
│   │                          scripts/generate-api.mjs), the JSON-Schema subset validator, Parse
│   ├── httpapi/               server.go (mux, middleware, refusals, security headers, network address),
│   │                          access_routes.go, app_routes.go, public_routes.go, dev_routes.go
│   ├── web/                   the web app embedded from dist/ (copied from app/dist by scripts/build.sh),
│   │                          SPA fallback, caching
│   ├── platform/              ISO times, secrets (random tokens and IDs, HMAC-SHA-256 with the pepper)
│   ├── archtest/              test only: the dependency and purity rules below, and the one module
│   └── testkit/               test only: the use-case harness
├── test/
│   └── usecases/              black-box use-case tests through HTTP: ucNN_*_test.go, named by ID
├── scripts/                   build.sh, verify.sh, test-uc.sh, test-e2e.sh, generate-api.mjs, uc-coverage.mjs
├── legacy/backend-ts/         the earlier TypeScript backend, read-only, until the port is done
├── extension/                 Chrome extension, TypeScript
│   ├── src/
│   │   ├── content/
│   │   │   ├── detect/        which page is this
│   │   │   ├── readers/       the only code that knows GitLab: rest_reader over /api/v4, jira_keys
│   │   │   ├── clicks/        listeners that trigger a new read
│   │   │   └── panel/         Balto panel on the MR page
│   │   ├── background/
│   │   │   ├── sync/          client, fingerprint, outbox (sent and kept)
│   │   │   ├── scheduler/     page triggers, fresh looks, background refresh, history import
│   │   │   ├── guard/         scope check before anything is sent
│   │   │   └── token/         Balto's address and the token
│   │   ├── popup/             status and connect
│   │   └── api/               generated from api/, never edited by hand
│   └── test/
│       └── fixtures/          saved GitLab pages and answers, per GitLab version
├── e2e/                       Playwright tests against bin/balto serve --dev
└── app/                       React web application in TypeScript, installable, for computer and phone
    ├── src/
    │   ├── features/          home, queue, my_mrs, mr_card, notifications, calendar, members,
    │   │                      review_plans, insights, setup
    │   ├── platform/          shell, routing, team switcher, project filter, live sync, service worker
    │   │                      and push, the device's teams and the access screens, links
    │   ├── design_system/     tokens and components from docs/ux/foundations.md
    │   └── api/               generated from api/, never edited by hand
    └── test/
```

`npm run build` builds the web app and the extension, copies `app/dist` to `internal/web/dist`, and builds `bin/balto` with `CGO_ENABLED=0`, so the binary is static and runs in a `scratch` container.

Dependency rules, enforced by `internal/archtest` (`go test ./internal/archtest`):

- **`internal/domain/...`** imports only the standard library and other domain packages. Never `database/sql`, `net/...`, `os`, `log`, `log/slog`, `crypto/rand`, `math/rand`, `io/fs` or `syscall`, and never `time.Now`, `time.Since` or `time.Until`: pure code takes the current time as an argument.
- **`internal/domain/clock`** imports nothing of Balto; **`internal/domain/timeline`** imports only the clock.
- **`internal/app`** imports the domain, `internal/store` (the port only) and `internal/platform`. Never `internal/store/sqlite`, `internal/httpapi`, `internal/web`, `internal/testkit`, `database/sql`, `net` or `net/http`.
- **`internal/httpapi`** imports `internal/app`, `internal/contract`, the domain and `internal/platform`. Never `internal/store` or `database/sql`. Neither does `internal/contract`.
- **Only `cmd/balto` and `internal/testkit`** import `internal/store/sqlite` and `internal/web`, and wire them.
- **Only the dispatcher** (`internal/app/dispatcher.go`) calls a `NotificationChannel`. Checked by review until the channels exist.
- **No package imports a GitLab, Jira, mail or identity client.** A deny-list in the same test fails the build.
- **`go.mod` has exactly one direct requirement**, `modernc.org/sqlite`. Adding a module needs a person's approval.
- In the extension, only `content/readers/` touches the page's structure, only `background/` holds the token, and everything sent passes `background/guard/`.
- In the app, `features/*` import `platform/`, `design_system/` and `api/`, never each other.

## 7. Tests at this level

| Kind | What it covers | Where |
|---|---|---|
| Rule tables | Each row of the `DeriveState` table, each case of `BuildTimeline`, each alternative flow that changes the holder. Table-driven, `t.Run` named by the legacy test's name. | `internal/domain/timeline/*_test.go` |
| Clock tests | Bern time, both daylight-saving changes in Bern, part-time working days, time off, holidays, review windows. | `internal/domain/clock/clock_test.go` |
| Reviewer rule tables | Each row of the `ChooseReviewers` table, each eligibility condition and each step of the next-developer order. | `internal/domain/core/choose_reviewers_test.go` |
| Use-case tests | Every main flow, alternative flow and error, named by its ID, for example `t.Run("UC-05 A3: …")`. Black box through the real HTTP handler, a fresh SQLite file per test, observations fed in through the public API. | `test/usecases/` |
| Contract checks | Every answer the harness receives is checked against the contract's schema for its path, method and status. Every request body is refused on an unknown field. | `internal/testkit`, `internal/contract` |
| Scoping tests | Every `/api/app` endpoint refuses a member token of another team with 404, never 403, so nothing reveals that the thing exists. A token of another team never reaches another team's data through `/api/v1` either. | `test/usecases/` |
| Access tests | Join and device links: a wrong, rotated, used or expired secret answers `link_invalid`; names unique in a team; avatars by size and first bytes; the limits per network address. Member tokens, join secrets and device links are stored as hashes only. | `test/usecases/` |
| Store tests | Create twice, update of a missing document, every filter, ordering, rollback, migrations applied twice, update or delete of an append-only document aborts, a backup that opens and reads, concurrent writers without `SQLITE_BUSY`. | `internal/store/sqlite/sqlite_test.go` |
| Architecture tests | The dependency rules, purity and the one module (section 6). | `internal/archtest` |
| Replay tests | Recorded sequences of real GitLab events with the expected timeline. Run again whenever a rule changes. Not built yet. | `test/replay/` (planned) |
| Late-observation tests | The same MR history observed promptly and observed hours late must give the same timeline. | `internal/domain/timeline` |
| Address tests | `detectInstallation` on saved GitLab and Jira pages, with and without a sub-path, and on pages that are neither. Base address normalisation on spellings of the same address. | `extension/test/`, `test/usecases/` |
| Reader tests | The extension's readers against saved GitLab pages and answers for each supported GitLab version, including pages where a field is missing. | `extension/test/` |
| Public API tests | Token rights, expiry and revocation, the closed schema, scoping to team and project, idempotency, rate limits. | `test/usecases/` |
| Client tests | Component tests per feature against a fake API. End-to-end runs with Playwright against `bin/balto serve --dev`: create a team, join through its link, the queue and a notification action. | `app/test/`, `e2e/` |

The harness, `internal/testkit`, mirrors the legacy TypeScript one so tests port line by line:

```go
h := testkit.New(t)                          // fresh SQLite file in t.TempDir(), clock at 2026-11-23T09:00:00.000Z
h.SetNow("2026-11-23T10:00:00.000Z"); h.Advance(30) // minutes
h.RunWorker()                                // one run of the worker, as cmd/balto does
team := h.CreateTeam()                       // "Payments", Teo Admin: team.Client, team.TeamID, team.JoinLink, team.Secret
ana := h.Join(team, "Ana", "Member")         // a member with its own client and member token
tok := h.Token(team.Client, "sync", "read")  // an API token
tp := h.TeamWithProject("payments/api")      // team, GitLab address, project and token
h.Send(tok.Secret, []map[string]any{testkit.Observation(nil)})
c.Get(path) / c.Post(path, body) / c.Put / c.Patch / c.Delete // → *Response; r.Status(t, 200), r.JSON(t, &v)
```
