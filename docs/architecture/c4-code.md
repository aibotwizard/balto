# C4: Code

**Question:** what do the core types, rules, tables and folders look like?

Previous: [C3 components](c3-components.md) · [Architecture overview](README.md)

This level is kept only for the parts that must not drift: the domain model, the rule that decides the holder, the rule that names the reviewer, the public API, the tables and the folder layout. Everything else is best read in the code once it exists.

No code has been written yet. The types below are the design the first implementation follows. Examples are in TypeScript, the proposed language of the backend and the browser extension.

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
        +string[] allowedEmailDomains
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
        +string email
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
    class InviteLink {
        +ProjectId[] defaultProjects
        +Instant expiresAt
        +Instant revokedAt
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
    Team "1" --> "*" InviteLink : issues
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

```ts
type MrState =
  | 'draft'
  | 'automated_checks'
  | 'needs_reviewer'
  | 'waiting_for_review'
  | 'with_author'
  | 'ready_to_merge'
  | 'merged'
  | 'awaiting_verification'
  | 'closed';

type Holder =
  | { kind: 'author'; member: MemberId }       // the accountable human
  | { kind: 'reviewers'; members: MemberId[] } // each pending approver
  | { kind: 'automation' }                     // pipeline and AI reviewer
  | { kind: 'nobody' };                        // an error state to remove

// Away is derived from the calendar (time off or a non-working day). Only at_capacity is stored.
type Availability =
  | { kind: 'available' }
  | { kind: 'at_capacity'; since: Instant }
  | { kind: 'away'; until: LocalDate };

type MemberRole = 'admin' | 'member';

// A raw event is either an observation sent through the public API or an action taken in Balto.
type EventSource = 'extension' | 'api_client' | 'balto_action';
type TokenRight = 'sync' | 'read';
type MemberStatus = 'waiting_for_approval' | 'active' | 'removed';

// Balto keeps one time: Bern, Switzerland. Every LocalDate and LocalTime is in this zone,
// and the app shows every date and time in it, whatever the device's zone.
const BALTO_ZONE = 'Europe/Zurich';

// The days a member works for this team and the hours on each, in Bern time.
type WorkingPattern = { [day in Weekday]?: { from: LocalTime; to: LocalTime } };

// The lead's choice of who reviews a ticket (UC-22).
type ReviewMode =
  | 'sparring'   // named partners follow the whole ticket
  | 'pool'       // one person out of a named set, per MR
  | 'anyone';    // the next developer of the project; also used when there is no plan

type PlanMember = { member: MemberId; accepted: boolean; standInFor?: MemberId; standInUntil?: LocalDate };
type PlanStatus = 'active' | 'ended';

// How the reviewer of an MR was chosen. Stored on the assignment and shown on the MR card.
type ReviewerRoute =
  | 'chosen_by_author'   // the author set a reviewer in GitLab
  | 'sparring_partner'   // plan mode sparring
  | 'pool'               // plan mode pool
  | 'anyone'             // plan mode anyone, or no plan
  | 'stand_in';          // no partner or pool member was free; the next developer covers this MR

type Lane = 'standard' | 'sensitive' | 'low';

type AssignmentCause =
  | 'author_chose' | 'auto_assigned' | 'handed_off'
  | 'reassigned_by_author' | 'taken' | 'holder_went_away';

type ReminderStep =
  | 'assigned' | 'halfway' | 'target_missed' | 'buffer_passed'
  | 'commitment_missed' | 'author_stale' | 'approved_stale'
  | 'checks_unanswered' | 'verification_due';
```

## 2. The rule that decides the holder

The timeline engine is a pure function. It receives a snapshot built from the MR's events and returns the state and holder. It reads no database, calls no network and takes the current time as an argument.

```ts
function deriveState(mr: MrSnapshot): { state: MrState; holder: Holder | null };

function buildTimeline(
  events: RawEvent[],          // observations and Balto actions
  hours: WorkingHoursLookup,   // from the working clock
): TimelineInterval[];
```

`deriveState` checks the conditions below in order. The first that matches decides.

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

The clock is pure. It reads every working pattern, holiday and review window in Bern time (`BALTO_ZONE`), and follows Bern's daylight-saving changes. The calendar component reads each member's working pattern, time off and the team's holidays from the database and hands them to the clock as data. A new or changed calendar entry therefore changes the clocks the same way a replay does.

```ts
// Built by the calendar component, consumed by the clock and the timeline engine.
// Every value is in Bern time (BALTO_ZONE). There is no per-member zone.
type WorkingHoursLookup = (member: MemberId) => {
  pattern: WorkingPattern;
  timeOff: { startsAt: Instant; endsAt: Instant }[];
  teamHolidays: LocalDate[];
  reviewWindows: LocalTime[];
  // The patterns before each change, each covering the days before its `until`. A changed pattern
  // applies from the day it is saved, so a rebuilt timeline keeps the hours that applied then.
  earlierPatterns?: { until: LocalDate; pattern: WorkingPattern }[];
};

interface WorkingClock {
  // Working minutes a member accrues between two instants.
  workingMinutesBetween(member: MemberId, from: Instant, to: Instant): Minutes;
  // The instant at which a member will have accrued the given working minutes.
  instantAfter(member: MemberId, from: Instant, minutes: Minutes): Instant;
  // The member's next working moment, honouring review windows unless urgent.
  nextDeliveryMoment(member: MemberId, from: Instant, urgent: boolean): Instant;
}
```

| Measure | Definition |
|---|---|
| First-response time | Working minutes from the start of a `waiting_for_review` interval to the reviewer's first response: a submitted review, an approval, a request for changes, a commitment, or a hand-off. |
| Time in review | Sum of working minutes over all `waiting_for_review` intervals of the MR, across rounds and reviewers. Commitments and hand-offs do not reset it. |
| Unowned time | Working minutes in `needs_reviewer`, counted in the author's hours. |
| Reminder due time | `instantAfter(holder, intervalStart, target)`, then moved to `nextDeliveryMoment`. |

## 3. The rule that names the reviewer

Assignment is a pure function over data it is given: the MR, the review plan that applies to it, and the candidates with their calendar and load. It is not a recommender and nothing in it is random (decision D15).

```ts
type Candidate = {
  member: MemberId;
  gitlabUsernameKnown: boolean;
  flaggedCannotApprove: boolean;    // said so with a "wrong person" hand-off in this project
  atCapacity: boolean;
  openReviews: number;
  openReviewsOnThisTicket: number;
  assignedToday: number;            // reviews assigned in the member's current working day
  assignedLastFiveWorkingDays: number;
  lastAssignedAt: Instant | null;
  workingMinutesBeforeNextTimeOff: Minutes; // from the working clock
  offUntil: Instant | null;         // set while on time off or a non-working day
  workingNow: boolean;              // inside their working hours at this moment (UC-05 A4)
};

function chooseReviewers(
  mr: AssignableMr,                 // the accountable human, GitLab's reviewers, and who is excluded from this MR; an MrSnapshot fits
  plan: ReviewPlan | null,          // the MR's own plan, else its ticket's, else the lead's general sparring partner as a plan, else null
  candidates: Candidate[],          // members allocated to the MR's project
  agreement: Agreement,
  now: Instant,
): { reviewers: MemberId[]; route: ReviewerRoute; picks: PickExplanation[] } | null;   // null: nobody is eligible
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
- When the function returns `null`, the MR stays in `needs_reviewer` (UC-05 E1).
- The result carries enough to explain the pick on the MR card, for example "Ben: 0 reviews today, 3 this week": `picks` holds the load each pick was made on.
- **A sparring partner is "back within the response target"** when their return is no further away than the target, counted on the wall clock. The function has no working clock, and a partner who is off over a weekend then gets a stand-in only if someone else is working.
- **As built (T1.4).** `backend/src/assignment/` gathers the candidates, calls the function and records the outcome: an `assign_reviewer` event for the timeline engine, the assignment, and the audit entry, in one transaction. An MR that needs a reviewer carries the moment it is due (`assignDueAt`, five minutes after the wait began); the worker asks every minute for the MRs that are due. The plan comes from the review plans component (T1.5).
- **As built (T1.5).** `backend/src/core/plans/plan_rules.ts` is pure: it finds the plan of an MR (its own, else its ticket's by attachment, Jira key or a stack of at most five open MRs, else the lead's general sparring partner) and turns it into the plan the function reads. A Sparring plan with no accepted partner, and a pool with fewer than two people still allocated to the project, are handed over as no plan, so the MR goes as Anyone (UC-22 A2, E3). `plans.ts` beside it stores and changes plans. With every partner reviewing, one `assign_reviewer` event names the first partner and lists the others in `others`; each gets an assignment. **Open, for the team:** `deriveState` row 10 still follows GitLab's count of approvals, so such an MR is "ready to merge" when GitLab says so, not when every partner has approved (UC-22 A9).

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
- **Separate from the app API.** The web app uses session endpoints that a token cannot call: team settings, tokens, the calendar, Insights.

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

// In the backend: one normal form, so that two spellings of one address compare equal.
function normaliseBaseAddress(input: string): BaseAddress | { error: 'malformed' | 'no_scheme' | 'has_page_path' };
```

- `detectInstallation` decides from what the page states about itself, never from the host name, because a self-hosted address can be anything.
- A project is identified by the team's GitLab base address plus the project's path. An MR's link must start with that base address or the observation is refused.
- The extension requests Chrome's access for exactly `base + "/*"`.

### Adapters

Only these interfaces let the backend reach another system. There is none for GitLab or Jira.

```ts
interface EmailSender {                  // invitations and join results only, never sign-in or review notifications
  sendInvitation(to: string, team: string, link: Url): Promise<DeliveryResult>;
  sendJoinResult(to: string, team: string, approved: boolean): Promise<DeliveryResult>;
}

// Who a person is, as the identity provider vouches for it.
type VerifiedIdentity = { email: string; emailVerified: boolean; signedInAt: Date };

interface IdentityVerifier {             // Firebase Authentication, or a stand-in on a local run
  readonly kind: 'firebase' | 'dev';
  readonly webConfig: { apiKey: string; authDomain: string; projectId: string } | null;  // public, for the web app
  verify(proof: string): Promise<VerifiedIdentity | null>;   // null: the provider does not confirm the proof
}

interface NotificationChannel {          // implemented by Web Push and by chat
  send(to: MemberId, message: Notification): Promise<DeliveryResult>;
  update(ref: MessageRef, message: Notification): Promise<void>;
  clear(ref: MessageRef): Promise<void>;   // Web Push: closes it only where Balto is open on the device
}
```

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

The reader runs in the background service worker, not in the page: `fetch(base + path, { credentials: 'include' })` on the team's address only, which Chrome allows with the member's session once the member has allowed Balto there. Checked in Chromium on 22 November 2026: the request carries the site's `SameSite=Lax` and `Strict` cookies. Calls to Balto use `credentials: 'omit'`, so GitLab never sees the token and Balto never sees a GitLab cookie.

### The extension's sync

- **Still the same (UC-24 A8).** For each MR, `background/sync/outbox.ts` remembers the fingerprint of the observation last sent in full and accepted. The fingerprint is the first 32 hex digits of the SHA-256 of the observation without `trigger`, `readerVersion` and `gitlabVersion`, in canonical JSON with keys in code-point order. The backend's dedupe key uses the same fingerprint (`intake.ts`), and `api/fixtures/fingerprint-vector.json` holds one value both sides test. An identical read goes in `stillTheSame`; Balto answers `unchanged` when it holds a raw event with that fingerprint, and `send_in_full` otherwise, and then the extension sends it in full at once.
- **Kept while Balto is out of reach (E3).** On a network failure, a 5xx or a 429, the latest observation of each MR is kept in `chrome.storage.local`. An older one never replaces a newer one. The 24 hours run from when that state was first kept, and failed retries do not extend them. Each minute what is kept is sent again, through the guard again.
- **Portions.** At most 200 observations and 200 "still the same" per request, as the contract allows. A snapshot is marked complete only when it fits in one request and nothing was dropped.
- **Scheduler (`background/scheduler/`).** `balto.minute` every minute: what was kept, fresh looks, MR tabs not read for five minutes, the history import. `balto.refresh` every ten minutes: the open MRs of every tracked project, unless the member switched it off. A tab on the team's GitLab is read when it finishes loading and when it is shown again, unless it was read in the last minute. A job still running is not started again.
- **History import (`scheduler/history.ts`).** Twenty merged MRs per portion, listed oldest first by creation, `updated_after` 90 days ago, keeping only those merged in the 90 days. Each portion is sent with `historyImport: { projectPath, read, total, done }`. Its place is kept in `chrome.storage.local` and advances only after Balto accepted the portion. Ten portions per run; the minute alarm continues it. A project the member cannot see (`not_visible`) is marked done and not tried again.

## 5. Tables

```mermaid
erDiagram
    TEAM ||--o{ MEMBER : has
    TEAM ||--o{ PROJECT : tracks
    TEAM ||--o{ AGREEMENT_VERSION : publishes
    TEAM ||--o{ INVITE_LINK : issues
    TEAM ||--o{ TEAM_HOLIDAY : observes
    PROJECT ||--o{ PROJECT_MEMBER : allocates
    MEMBER ||--o{ PROJECT_MEMBER : works_on
    MEMBER ||--o{ SESSION : opens
    MEMBER ||--o{ TIME_OFF : takes
    PROJECT ||--o{ REVIEW_PLAN : hosts
    MEMBER ||--o{ REVIEW_PLAN : leads
    REVIEW_PLAN ||--o{ REVIEW_PLAN_MEMBER : names
    MEMBER ||--o{ REVIEW_PLAN_MEMBER : is_partner_or_in_pool
    REVIEW_PLAN ||--o{ MERGE_REQUEST : applies_to
    MEMBER ||--o{ DEVICE : registers
    PROJECT ||--o{ MERGE_REQUEST : contains
    MERGE_REQUEST ||--o{ RAW_EVENT : receives
    MEMBER ||--o{ API_TOKEN : creates
    API_TOKEN ||--o{ RAW_EVENT : sent
    API_TOKEN ||--o{ TOKEN_EXCLUSION : may_have
    MERGE_REQUEST ||--o{ FRESH_LOOK : wants
    TEAM ||--o{ TICKET : knows
    MERGE_REQUEST ||--o{ TIMELINE_INTERVAL : derives
    MERGE_REQUEST ||--o{ REVIEWER_ASSIGNMENT : has
    MERGE_REQUEST ||--o{ REMINDER : schedules
    REVIEWER_ASSIGNMENT ||--o| COMMITMENT : carries
    MEMBER ||--o{ REVIEWER_ASSIGNMENT : reviews
    MEMBER ||--o{ NOTIFICATION : receives
    REMINDER ||--o{ NOTIFICATION : produces
    WORK_TYPE ||--o{ MERGE_REQUEST : labels
    MERGE_REQUEST ||--o| VERIFICATION : gets

    TEAM {
        bigint id PK
        text name
        jsonb allowed_email_domains
        text gitlab_url
        text jira_url
        text ai_reviewer_username
        timestamptz created_at
    }
    MEMBER {
        bigint id PK
        bigint team_id FK
        text first_name
        text last_name
        text email UK
        timestamptz email_verified_at
        text role
        text status
        bigint gitlab_user_id
        text gitlab_username
        bigint general_partner_member_id FK
        text general_partner_scope
        timestamptz general_partner_accepted_at
        jsonb working_pattern
        jsonb review_windows
        jsonb earlier_patterns
        timestamptz at_capacity_since
        timestamptz at_capacity_confirmed_at
        timestamptz last_review_assigned_at
    }
    PROJECT {
        bigint id PK
        bigint team_id FK
        text gitlab_path UK
        bigint added_by_member_id FK
        text name
        int response_target_override
        timestamptz archived_at
        jsonb history_import
    }
    PROJECT_MEMBER {
        bigint project_id FK
        bigint member_id FK
    }
    INVITE_LINK {
        bigint id PK
        bigint team_id FK
        text token_hash UK
        jsonb default_project_ids
        bigint created_by_member_id FK
        timestamptz expires_at
        timestamptz revoked_at
    }
    SESSION {
        bigint id PK
        bigint member_id FK
        text token_hash UK
        bigint device_id FK
        timestamptz last_used_at
        timestamptz expires_at
    }
    DEVICE {
        bigint id PK
        bigint member_id FK
        text label
        text push_endpoint UK
        jsonb push_keys
        text push_state
        timestamptz last_used_at
    }
    TIME_OFF {
        bigint id PK
        bigint member_id FK
        timestamptz starts_at
        timestamptz ends_at
        text private_note
    }
    TEAM_HOLIDAY {
        bigint team_id FK
        date day
        text name
    }
    REVIEW_PLAN {
        bigint id PK
        bigint project_id FK
        text jira_key
        text title
        bigint single_merge_request_id FK
        bigint lead_member_id FK
        text mode
        boolean every_partner_reviews
        text status
        timestamptz started_at
        timestamptz ended_at
    }
    REVIEW_PLAN_MEMBER {
        bigint review_plan_id FK
        bigint member_id FK
        timestamptz accepted_at
        bigint stand_in_for_member_id FK
        date stand_in_until
    }
    MERGE_REQUEST {
        bigint id PK
        bigint project_id FK
        int gitlab_iid
        text title
        bigint accountable_member_id FK
        boolean agent_authored
        boolean urgent
        text lane
        text work_type
        int ai_findings_open
        int ai_critical_dismissed
        text state
        jsonb holder
        text jira_key
        bigint review_plan_id FK
        text web_url
        timestamptz last_seen_at
        bigint last_seen_by_member_id FK
        timestamptz assign_due_at
        jsonb no_reviewer
        jsonb assigned
    }
    RAW_EVENT {
        bigint id PK
        bigint merge_request_id FK
        text source
        bigint reported_by_member_id FK
        bigint api_token_id FK
        text dedupe_key UK
        timestamptz gitlab_updated_at
        timestamptz received_at
        jsonb payload
    }
    API_TOKEN {
        bigint id PK
        bigint member_id FK
        text name
        text token_hash UK
        jsonb rights
        timestamptz created_at
        timestamptz expires_at
        timestamptz last_used_at
        timestamptz revoked_at
    }
    TOKEN_EXCLUSION {
        bigint id PK
        bigint api_token_id FK
        timestamptz excluded_from
        bigint decided_by_member_id FK
    }
    FRESH_LOOK {
        bigint id PK
        bigint merge_request_id FK
        text reason
        timestamptz wanted_at
        timestamptz answered_at
    }
    TICKET {
        bigint id PK
        bigint team_id FK
        text jira_key
        text url
        text summary
        text issue_type
        text priority
        text status
        text epic_key
        timestamptz seen_at
    }
    TIMELINE_INTERVAL {
        bigint id PK
        bigint merge_request_id FK
        text state
        jsonb holder
        timestamptz started_at
        timestamptz ended_at
        int working_minutes
        int round
    }
    REVIEWER_ASSIGNMENT {
        bigint id PK
        bigint merge_request_id FK
        bigint member_id FK
        text route
        text cause
        timestamptz assigned_at
        timestamptz first_response_at
        int hand_off_count
    }
    REMINDER {
        bigint id PK
        bigint merge_request_id FK
        bigint recipient_member_id FK
        text step
        timestamptz due_at
        text status
    }
    NOTIFICATION {
        bigint id PK
        bigint member_id FK
        bigint reminder_id FK
        text channel
        text external_ref
        text status
        timestamptz sent_at
    }
    WORK_TYPE {
        text label PK
        boolean promoted_to_low
        boolean suspended
        int daily_cap
        timestamptz promoted_at
    }
    VERIFICATION {
        bigint id PK
        bigint merge_request_id FK
        bigint verifier_member_id FK
        timestamptz due_at
        text result
        timestamptz decided_at
    }
    AUDIT_ENTRY {
        bigint id PK
        text target_system
        text action
        text cause
        jsonb detail
        timestamptz at
    }
```

Rules for the tables:

- `RAW_EVENT` is append-only. Rows are never updated or deleted. `dedupe_key` is unique. Each row names the member and the token that sent it. An observation that changes nothing only moves `MERGE_REQUEST.last_seen_at` and is not stored again. `dedupe_key` is the MR's id and the observation's fingerprint (section 4, "The extension's sync"); a "still the same" is accepted only when a row with that key exists.
- Excluding a leaked token's observations adds a `TOKEN_EXCLUSION` row. The events stay, and the timeline engine skips them on the next rebuild.
- `API_TOKEN.token_hash` holds a hash. The token itself is shown once and never stored.
- A project is identified by the team's `gitlab_url` and its `gitlab_path`. `gitlab_url` and `jira_url` hold normalised base addresses of the company's self-hosted installations. No GitLab or Jira credential is stored anywhere.
- `TIMELINE_INTERVAL`, `MERGE_REQUEST.state` and `MERGE_REQUEST.holder` are derived. They can be dropped and rebuilt from `RAW_EVENT`.
- No table stores a diff or file content (constitution article 12). AI findings are stored as counts, never as text.
- A work type's track record is not stored. It is computed from the timelines, reverts and verifications of its MRs.
- A ticket has at most one active `REVIEW_PLAN`: `(project_id, jira_key)` is unique among active plans. A plan with `single_merge_request_id` applies to that MR only and wins over the ticket's plan.
- As built (T1.5): the people of a plan are a list on the plan's document (`people`, each with `askedAt`, `acceptedAt`, `declinedAt`, `standInFor`, `standInUntil`), in place of `REVIEW_PLAN_MEMBER`, and the people taken out because they left the project are kept in `removed`. The key documents are in `reviewPlanKeys`: `<project>:<jira key>` for a ticket, `mr:<id>` for a plan of one MR. A plan for work without a Jira key has no key document. `MERGE_REQUEST` also holds `source_branch` and `target_branch`, to see a stack, and a member's general sparring partner is `MEMBER.general_partner` (who, asked, accepted, declined, only with Sparring).
- `MEMBER.email` is unique across the installation: one address, one team, for now.
- No table stores a time zone. `working_pattern`, `review_windows`, `TEAM_HOLIDAY.day` and every `date` are in Bern time (`Europe/Zurich`); every `timestamptz` is an instant.
- `INVITE_LINK.token_hash` and `SESSION.token_hash` hold hashes. The invite token and the session token are never stored in clear.
- No table stores a password or a proof of identity. Since 25 November 2026 people sign in through Firebase Authentication, so the table `EMAIL_CHALLENGE` (the `emailChallenges` collection) no longer exists.
- Since 26 November 2026 the collection `signInCodes` holds the sign-in code of UC-02 A8: one document per address, keyed by the hash of the address, with the hash of the one code that works, when it expires, the wrong tries left, and the count of codes sent in the current hour. No code and no address is stored in clear.
- Since 26 November 2026 (UC-02 E3, E8, E9) the key of a `signInCodes` document is the hash of the address without its tag, so `name+x@` and `name@` share one count; the code's hash still binds it to the address it was mailed to. The document also counts wrong tries over 24 hours, across codes, and holds the address for 24 hours after ten. One more document in the same collection, `installation`, counts the codes of the whole installation over 24 hours. Asking for a code is one transaction. The limits per network address are not stored: `auth/throttle.ts` keeps them in the memory of each `api` instance (at most two), so a refusal reads nothing from Firestore. The client's address is `Fastly-Client-IP`, set by Hosting's CDN, else the last entry of `X-Forwarded-For`.
- A `DEVICE` is one browser a member signed in with. When push is on, it holds that browser's Web Push registration: the endpoint and its keys. They are cleared when the push service reports the registration gone, or the member removes the device.
- `PROJECT.history_import` holds the latest progress of the 90-day history import (`read`, `total`, `done`, who sent it, when). While one is not done, the baseline is partial (UC-01 E7, UC-13 E3).
- `TIME_OFF.private_note` is returned only to its owner. Entries of one member never overlap: an overlapping or touching entry is merged into one when saved (UC-12 E2).
- `MEMBER.earlier_patterns` keeps each working pattern a member replaced, with the day it stopped applying. `MEMBER.at_capacity_confirmed_at` is when the member last confirmed At capacity (UC-12 E3).
- `TEAM_HOLIDAY` has one row per team and day; its document ID is the team and the day.
- `MEMBER.status = 'removed'` keeps the row, because timelines refer to it. The email address is freed.
- Every table carries `team_id` or reaches it through its project or member, and every query filters on it.
- The database is Cloud Firestore (decision D4). Each table is a collection, and each row a document. The types in the diagram are logical: `bigint` and `int` are stored as integers, `jsonb` as maps, `timestamptz` as timestamps, and `date` as `YYYY-MM-DD` strings. References are stored as document IDs.
- Firestore has no unique constraint. Each unique key above (for example `MEMBER.email`, or one active `REVIEW_PLAN` per ticket) has a key document whose ID is the key, created in the same transaction as the row.
- The job queue is a collection with a due time and an idempotency key, and is not shown here. A job is taken in a transaction, so two runs of the worker cannot both take it.
- As built (T1.10): the job queue of the ladder is the `reminders` collection itself. A `REMINDER` also holds `key`, `urgent`, `send_at` (its due time as a job: `due_at`, or later while it is held), why it is held, and the number of delivery attempts; its document ID is the MR and the key. A `NOTIFICATION` has the reminder's ID, the channels that delivered it, and the day in Bern time for the daily cap. `MERGE_REQUEST` also holds `first_seen_at`, `last_activity_at`, `reminder_held_since` and `could_not_reach`.
- Every query has its index in `firestore.indexes.json`. A query without one fails, so it is caught by the emulator tests.
- A change of document shape is a versioned job that rewrites the documents in small steps. Nothing is changed by hand in the console.

## 6. Folder layout

```text
balto/
├── AGENTS.md
├── docs/                      mission, constitution, use cases, architecture, deployment, plan
├── firebase.json              Hosting (with the /api/** rewrite), functions, Firestore, emulators
├── .firebaserc                the project alias
├── firestore.rules            denies every client read and write
├── firestore.indexes.json     one index per query
├── api/                       OpenAPI contract: public API and app API, the source for both generated clients
├── backend/
│   ├── src/
│   │   ├── core/
│   │   │   ├── timeline/      deriveState, buildTimeline (pure)
│   │   │   ├── clock/         WorkingClock (pure), in Bern time
│   │   │   ├── teams/         team creation, allowed domains, invite links, join requests
│   │   │   ├── roster/        members, projects, allocation, agreement versions (the rules in agreement_rules.ts are pure)
│   │   │   ├── calendar/      working days, time off, team holidays, review windows
│   │   │   ├── plans/         review plans: mode per ticket, partners, pools, which MRs belong
│   │   │   ├── assignment/    chooseReviewers: applies the plan, picks the next developer (pure)
│   │   │   ├── actions/       nudge, reassign, hand off, commit, take, hand back (as built: take.ts, the response clock and who may take; respond.ts, the times to commit to, exclusions and the hand-off limit; author.ts, when the author may nudge, reassign, mark urgent and hand back, and the next action)
│   │   │   ├── escalation/    reminder ladder, digest (as built: ladder.ts plans an MR's reminders, pure; schedule.ts keeps the stored reminders in step with it)
│   │   │   ├── insights/      percentiles, load, health checks, privacy filter
│   │   │   ├── checks/        automated checks gate, Phase 2
│   │   │   ├── lanes/         gates and track record, Phase 3
│   │   │   └── verification/  check after merge, Phase 3
│   │   ├── gateways/
│   │   │   ├── channels/      Web Push, chat
│   │   │   ├── email/         invitations and join results
│   │   │   └── identity/      Firebase Authentication, and a stand-in for local runs
│   │   ├── assignment/        names the reviewer: gathers the candidates, calls chooseReviewers, records the assignment; take_over.ts records "Take it"; review_actions.ts records commit, hand off and snooze, and offers their choices; author_actions.ts records nudge, reassign, urgent and hand back
│   │   ├── intake/            observation validation, de-duplication and storage
│   │   ├── freshness/         last seen, fresh looks wanted
│   │   ├── dispatch/          the only code that sends notifications (as built: dispatcher.ts takes the due reminders and applies hours, freshness, activity and the cap; messages.ts words them)
│   │   ├── auth/              identity.ts checks the proof of identity and starts the session; codes.ts mails and checks the sign-in code (UC-02 A8); throttle.ts, the limits per network address (UC-02 E9); sessions.ts; tokens.ts, the API tokens; team scoping
│   │   ├── http/
│   │   │   ├── public/        /api/v1, called with a token
│   │   │   └── app/           called by the web app with a session, changes since
│   │   ├── db/                Firestore queries, document shapes, key documents
│   │   ├── api.ts             the api function: the HTTP handler
│   │   ├── worker.ts          the worker and onObservation functions
│   │   ├── billing_guard.ts   switches billing off on a budget alert
│   │   └── index.ts           exports the functions for Firebase
│   └── test/
│       ├── use-cases/         one file per use case, tests named by ID
│       └── replay/            stored event sequences and expected timelines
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
│   │   │   └── token/         token storage
│   │   ├── popup/             status and connect
│   │   └── api/               generated from api/, never edited by hand
│   └── test/
│       └── fixtures/          saved GitLab pages and answers, per GitLab version
├── deploy/
│   └── deploy.sh              the one command: check, build, firebase deploy, verify
└── app/                       React web application in TypeScript, installable, for computer and phone
    ├── src/
    │   ├── features/
    │   │   ├── home/
    │   │   ├── queue/
    │   │   ├── my_mrs/
    │   │   ├── mr_card/
    │   │   ├── notifications/ action screen, inbox, install and push guide
    │   │   ├── calendar/
    │   │   ├── members/
    │   │   ├── review_plans/
    │   │   ├── insights/
    │   │   └── setup/
    │   ├── platform/          shell, routing, project filter, live sync, service worker and push, sign-up and sign-in (access/, where identity.ts is the only file that opens Firebase Authentication), links
    │   ├── design_system/     tokens and components from docs/ux/foundations.md
    │   └── api/               generated from api/, never edited by hand
    └── test/
```

Dependency rules, enforced by a lint check:

- `core/` imports nothing from `gateways/`, `http/` or `db/`. It depends on interfaces only.
- `core/timeline/` and `core/clock/` import nothing outside themselves.
- Nothing in `backend/` imports a GitLab or Jira client library. A lint check fails the build if one is added.
- Only `dispatch/` imports `gateways/channels/`.
- In the extension, only `content/readers/` touches the page's structure, only `background/` holds the token, and everything sent passes `background/guard/`.
- Only `core/teams/` uses the email interface. Only `auth/` uses the identity interface.
- `core/assignment/` receives calendars, load counts and review plans as data from `core/calendar/`, `core/roster/` and `core/plans/`. It reads no database and no clock.
- In the app, `features/*` import `platform/`, `design_system/` and `api/`, never each other.
- `api.ts` and `worker.ts` do not import each other. Only `index.ts` imports both.

Two rules come from the host and are checked by review, not by lint: every function sets `maxInstances`, and nothing is added that needs a paid tier or runs all the time ([C2 deployment](c2-containers.md#deployment), constitution article 24).

## 7. Tests at this level

| Kind | What it covers | Where |
|---|---|---|
| Rule tables | Each row of the `deriveState` table, and each alternative flow that changes the holder. | `test/use-cases/` |
| Use-case tests | Every main flow, alternative flow and error, named by its ID, for example `UC-05 A3`. Adapters are replaced by fakes, and observations are fed in through the public API. | `test/use-cases/` |
| Replay tests | Recorded sequences of real GitLab events with the expected timeline. Run again whenever a rule changes. | `test/replay/` |
| Clock tests | Bern time, both daylight-saving changes in Bern, part-time working days, time off, holidays, review windows. | `core/clock/` |
| Reviewer rule tables | Each row of the `chooseReviewers` table, each eligibility condition and each step of the next-developer order. | `test/use-cases/` |
| Access tests | Every endpoint refuses another team's data. Domain and invite-link limits. A proof that is not confirmed, not verified or too old is refused. | `test/use-cases/` |
| Address tests | `detectInstallation` on saved GitLab and Jira pages, with and without a sub-path, and on pages that are neither. `normaliseBaseAddress` on spellings of the same address. | `extension/test/`, `test/use-cases/` |
| Reader tests | The extension's readers against saved GitLab pages and answers for each supported GitLab version, including pages where a field is missing. | `extension/test/` |
| Public API tests | Token rights, expiry and revocation, the closed schema, scoping to team and project, idempotency, rate limits. | `test/use-cases/` |
| Late-observation tests | The same MR history observed promptly and observed hours late must give the same timeline. | `test/replay/` |
| Client tests | Component tests per feature against a fake API. One end-to-end run per browser engine for joining by invite link, sign-in, queue and a notification action. | `app/test/` |
