// Package timeline is the timeline engine (C4 section 2): it replays an MR's events into its
// state, its holder and its intervals. Pure: no database, no network, no reading the current time.
package timeline

import (
	"encoding/json"

	"balto/internal/domain/clock"
)

// Url is an address.
type Url = string

// MrState is the state of an MR as Balto derives it.
type MrState string

const (
	StateDraft                MrState = "draft"
	StateAutomatedChecks      MrState = "automated_checks"
	StateNeedsReviewer        MrState = "needs_reviewer"
	StateWaitingForReview     MrState = "waiting_for_review"
	StateWithAuthor           MrState = "with_author"
	StateReadyToMerge         MrState = "ready_to_merge"
	StateMerged               MrState = "merged"
	StateAwaitingVerification MrState = "awaiting_verification"
	StateClosed               MrState = "closed"
)

// Lane is which human review an MR needs.
type Lane string

const (
	LaneStandard  Lane = "standard"
	LaneSensitive Lane = "sensitive"
	LaneLow       Lane = "low"
)

// GitLabUserRef is a GitLab user as an observation shows them.
type GitLabUserRef struct {
	Username string `json:"username"`
	Name     string `json:"name"`
	IsBot    bool   `json:"isBot"`
}

// ReviewState is GitLab's reviewer state.
type ReviewState string

const (
	ReviewUnreviewed       ReviewState = "unreviewed"
	ReviewStarted          ReviewState = "review_started"
	ReviewReviewed         ReviewState = "reviewed"
	ReviewRequestedChanges ReviewState = "requested_changes"
	ReviewApproved         ReviewState = "approved"
)

// ActivityKind is a kind of entry in GitLab's activity.
type ActivityKind string

const (
	ActivityMarkedReady      ActivityKind = "marked_ready"
	ActivityMarkedDraft      ActivityKind = "marked_draft"
	ActivityReviewRequested  ActivityKind = "review_requested"
	ActivityReviewSubmitted  ActivityKind = "review_submitted"
	ActivityChangesRequested ActivityKind = "changes_requested"
	ActivityApproved         ActivityKind = "approved"
	ActivityApprovalRemoved  ActivityKind = "approval_removed"
	ActivityPushed           ActivityKind = "pushed"
	ActivityCommented        ActivityKind = "commented"
	ActivityMerged           ActivityKind = "merged"
	ActivityClosed           ActivityKind = "closed"
	ActivityReopened         ActivityKind = "reopened"
)

// MrStatus is GitLab's state of an MR.
type MrStatus string

const (
	StatusOpened MrStatus = "opened"
	StatusMerged MrStatus = "merged"
	StatusClosed MrStatus = "closed"
)

// Pipeline is the state of an MR's pipeline.
type Pipeline string

const (
	PipelineNone    Pipeline = "none"
	PipelineRunning Pipeline = "running"
	PipelineSuccess Pipeline = "success"
	PipelineFailed  Pipeline = "failed"
)

// Trigger is what made an extension read an MR. `by_hand`: entered by a member in the app (UC-26), never by a reader.
type Trigger string

const (
	TriggerOverview      Trigger = "overview"
	TriggerPageOpen      Trigger = "page_open"
	TriggerClick         Trigger = "click"
	TriggerBackground    Trigger = "background"
	TriggerFreshLook     Trigger = "fresh_look"
	TriggerHistoryImport Trigger = "history_import"
	TriggerByHand        Trigger = "by_hand"
)

// ObservedReviewer is one reviewer in GitLab's reviewer field.
type ObservedReviewer struct {
	User  GitLabUserRef `json:"user"`
	State ReviewState   `json:"state"`
}

// AiFindings are the counts of the AI reviewer's findings. Never their text.
type AiFindings struct {
	Open              int `json:"open"`
	Answered          int `json:"answered"`
	CriticalDismissed int `json:"criticalDismissed"`
}

// ActivityEntry is one entry of GitLab's activity.
type ActivityEntry struct {
	Kind  ActivityKind  `json:"kind"`
	Actor GitLabUserRef `json:"actor"`
	At    clock.Instant `json:"at"`
}

// MrObservation is what a browser saw of one MR at one moment. Metadata only (C4 section 4).
type MrObservation struct {
	GitlabURL              Url                `json:"gitlabUrl"`
	ProjectPath            string             `json:"projectPath"`
	Iid                    int                `json:"iid"`
	WebURL                 Url                `json:"webUrl"`
	Title                  string             `json:"title"`
	State                  MrStatus           `json:"state"`
	Draft                  bool               `json:"draft"`
	Author                 GitLabUserRef      `json:"author"`
	Assignees              []GitLabUserRef    `json:"assignees"`
	Reviewers              []ObservedReviewer `json:"reviewers"`
	ApprovedBy             []GitLabUserRef    `json:"approvedBy"`
	ApprovalsStillRequired *int               `json:"approvalsStillRequired"`
	Pipeline               Pipeline           `json:"pipeline"`
	HasConflicts           bool               `json:"hasConflicts"`
	Labels                 []string           `json:"labels"`
	SourceBranch           string             `json:"sourceBranch"`
	TargetBranch           string             `json:"targetBranch"`
	ChangedLines           *int               `json:"changedLines"`
	ChangedPaths           []string           `json:"changedPaths"` // null when unknown
	JiraKeys               []string           `json:"jiraKeys"`
	JiraURL                *Url               `json:"jiraUrl"`
	AiFindings             *AiFindings        `json:"aiFindings"`
	HasEvidenceBlock       bool               `json:"hasEvidenceBlock"`
	Activity               []ActivityEntry    `json:"activity"`
	GitlabUpdatedAt        clock.Instant      `json:"gitlabUpdatedAt"`
	Trigger                Trigger            `json:"trigger"`
	ReaderVersion          string             `json:"readerVersion"`
	GitlabVersion          *string            `json:"gitlabVersion"`
}

// Person is a GitLab user as the team knows them. MemberID is nil for someone who is not a member of the team.
type Person struct {
	MemberID       *string `json:"memberId"`
	GitlabUsername string  `json:"gitlabUsername"`
	Name           string  `json:"name"`
}

// HolderKind says whose move it is.
type HolderKind string

const (
	HolderAuthor     HolderKind = "author"     // the accountable human
	HolderReviewers  HolderKind = "reviewers"  // each pending approver; also the named verifier (row 1)
	HolderAutomation HolderKind = "automation" // pipeline and AI reviewer
	HolderNobody     HolderKind = "nobody"     // an error state to remove
	HolderNone       HolderKind = "none"       // merged or closed: nobody's move
)

// Holder is the one person, or the pipeline, whose move it is. Person is set for "author",
// People for "reviewers"; it marshals as the legacy union: {kind, person} or {kind, people} or {kind}.
type Holder struct {
	Kind   HolderKind `json:"kind"`
	Person *Person    `json:"person,omitempty"`
	People []Person   `json:"people,omitempty"`
}

func (h Holder) MarshalJSON() ([]byte, error) {
	switch h.Kind {
	case HolderAuthor:
		return json.Marshal(struct {
			Kind   HolderKind `json:"kind"`
			Person *Person    `json:"person"`
		}{h.Kind, h.Person})
	case HolderReviewers:
		people := h.People
		if people == nil {
			people = []Person{}
		}
		return json.Marshal(struct {
			Kind   HolderKind `json:"kind"`
			People []Person   `json:"people"`
		}{h.Kind, people})
	default:
		return json.Marshal(struct {
			Kind HolderKind `json:"kind"`
		}{h.Kind})
	}
}

// UrgentReason is why the author marked an MR urgent (UC-08 A2).
type UrgentReason string

const (
	UrgentIncident      UrgentReason = "incident"
	UrgentBlocksSeveral UrgentReason = "blocks_several"
)

// HandOffReason is why a reviewer passed an MR on (UC-07).
type HandOffReason string

const (
	HandOffNoCapacity  HandOffReason = "no_capacity"
	HandOffWrongPerson HandOffReason = "wrong_person"
	HandOffAway        HandOffReason = "away"
)

// ActionType is the kind of a Balto action.
type ActionType string

const (
	ActionHandBack       ActionType = "hand_back"
	ActionAssignReviewer ActionType = "assign_reviewer"
	ActionMarkUrgent     ActionType = "mark_urgent"
	// ActionNudge: UC-08 step 2, the author asks the holder once. The reminder is the dispatcher's; the engine does not read it.
	ActionNudge ActionType = "nudge"
	// ActionCommit: UC-07 A1, the reviewer promises a response by a moment. A response; the MR stays with them.
	ActionCommit ActionType = "commit"
	// ActionHandOff: UC-07, the reviewer passes the MR on. To nil returns it to "Needs reviewer" (E1).
	ActionHandOff ActionType = "hand_off"
	// ActionSnooze: UC-07 A2, private to the member. The engine does not read it.
	ActionSnooze ActionType = "snooze"
)

// BaltoAction is an action taken in Balto, as the legacy union of its types. The fields each
// type uses:
//   - hand_back, nudge: none
//   - assign_reviewer: Reviewer (memberId), Others (optional: every partner reviews, UC-22 A9)
//   - mark_urgent: Reason (optional UrgentReason)
//   - commit: Reviewer, PromisedFor
//   - hand_off: From, To (nil: nobody), Reason (HandOffReason or nil)
//   - snooze: Member, Until
//
// It marshals with exactly the fields of its type.
type BaltoAction struct {
	Type        ActionType    `json:"type"`
	Reviewer    string        `json:"reviewer,omitempty"`
	Others      []string      `json:"others,omitempty"`
	Reason      *string       `json:"reason,omitempty"`
	PromisedFor clock.Instant `json:"promisedFor,omitempty"`
	From        string        `json:"from,omitempty"`
	To          *string       `json:"to,omitempty"`
	Member      string        `json:"member,omitempty"`
	Until       clock.Instant `json:"until,omitempty"`
}

func (a BaltoAction) MarshalJSON() ([]byte, error) {
	out := map[string]any{"type": a.Type}
	switch a.Type {
	case ActionAssignReviewer:
		out["reviewer"] = a.Reviewer
		if a.Others != nil {
			out["others"] = a.Others
		}
	case ActionMarkUrgent:
		if a.Reason != nil {
			out["reason"] = *a.Reason
		}
	case ActionCommit:
		out["reviewer"] = a.Reviewer
		out["promisedFor"] = a.PromisedFor
	case ActionHandOff:
		out["from"] = a.From
		out["to"] = a.To
		out["reason"] = a.Reason
	case ActionSnooze:
		out["member"] = a.Member
		out["until"] = a.Until
	}
	return json.Marshal(out)
}

// Commitment is a reviewer's promise of a response (UC-07 A1).
type Commitment struct {
	MemberID    string        `json:"memberId"`
	PromisedFor clock.Instant `json:"promisedFor"`
	Round       int           `json:"round"`
	At          clock.Instant `json:"at"`
}

// HandOff is a reviewer passing an MR on (UC-07).
type HandOff struct {
	From   string         `json:"from"`
	To     *string        `json:"to"`
	Reason *HandOffReason `json:"reason"`
	At     clock.Instant  `json:"at"`
}

// EventKind is the kind of a timeline event.
type EventKind string

const (
	EventObservation EventKind = "observation"
	EventAction      EventKind = "action"
)

// TimelineEvent is an observation (ReceivedAt, ReportedBy, Observation) or an action (At, Actor, Action).
type TimelineEvent struct {
	ID          string         `json:"id"`
	Kind        EventKind      `json:"kind"`
	ReceivedAt  clock.Instant  `json:"receivedAt,omitempty"`
	ReportedBy  string         `json:"reportedBy,omitempty"`
	Observation *MrObservation `json:"observation,omitempty"`
	At          clock.Instant  `json:"at,omitempty"`
	Actor       string         `json:"actor,omitempty"`
	Action      *BaltoAction   `json:"action,omitempty"`
}

// TimelineInterval is one stretch of the MR's history with one state and one holder.
type TimelineInterval struct {
	State     MrState        `json:"state"`
	Holder    Holder         `json:"holder"`
	StartedAt clock.Instant  `json:"startedAt"`
	EndedAt   *clock.Instant `json:"endedAt"`
	// WorkingMinutes are whole working minutes, counted in the holder's working hours. The open
	// interval is counted up to `now`.
	WorkingMinutes int `json:"workingMinutes"`
	Round          int `json:"round"`
}

// ReplayMember is a member as the replay needs them.
type ReplayMember struct {
	ID             string  `json:"id"`
	GitlabUsername *string `json:"gitlabUsername"`
	// Name is used for a member GitLab has not shown on this MR. Empty: none.
	Name string `json:"name,omitempty"`
}

// ReplayInput is everything buildTimeline reads.
type ReplayInput struct {
	Events []TimelineEvent
	// Members are used to match GitLab usernames to members.
	Members []ReplayMember
	Hours   clock.WorkingHoursLookup
	// Now closes the working-minutes count of the open interval.
	Now              clock.Instant
	ExcludedEventIDs []string
	// Lane is computed by the lanes component, never here. Empty means standard.
	Lane Lane
	// AiChecksEnabled is false before Phase 2: the automated checks are the pipeline only.
	AiChecksEnabled bool
}

// ReplayResult is the MR as its events make it.
type ReplayResult struct {
	State     MrState            `json:"state"`
	Holder    Holder             `json:"holder"`
	Round     int                `json:"round"`
	Intervals []TimelineInterval `json:"intervals"`
	// AccountableHuman is the author, or for a bot author the first assignee. Nil means "Needs owner".
	AccountableHuman *Person `json:"accountableHuman"`
	AgentAuthored    bool    `json:"agentAuthored"`
	// AuthorOutsideTeam: the accountable human is not a member of the team.
	AuthorOutsideTeam bool     `json:"authorOutsideTeam"`
	NamedReviewers    []Person `json:"namedReviewers"`
	// ReviewStarted: named reviewers who started a review in GitLab and have not submitted it (UC-06 A3). Not a response.
	ReviewStarted []Person `json:"reviewStarted"`
	// AnsweredBy: UC-10 step 1, the named reviewers whose answer waits on the author. A hand-back clears it.
	AnsweredBy []Person `json:"answeredBy"`
	// Commitments: UC-07 A1, every commitment made, with the round it was made in.
	Commitments []Commitment `json:"commitments"`
	// HandOffs: UC-07, every hand-off, oldest first.
	HandOffs []HandOff `json:"handOffs"`
	// Latest is the winning observation: the newest gitlabUpdatedAt.
	Latest               *MrObservation `json:"latest"`
	FirstResponseMinutes *int           `json:"firstResponseMinutes"`
	TimeInReviewMinutes  int            `json:"timeInReviewMinutes"`
}

// SnapshotReviewer is one named reviewer as deriveState needs to see them.
type SnapshotReviewer struct {
	Person Person `json:"person"`
	// ReviewState is GitLab's reviewer state, as far as it is known. Informative; the two flags below decide.
	ReviewState ReviewState `json:"reviewState"`
	// Approved: this reviewer's approval is given and still stands.
	Approved bool `json:"approved"`
	// PassedToAuthor: requested changes or submitted comments, and the author has not handed back since (row 9).
	PassedToAuthor bool `json:"passedToAuthor"`
}

// Verification is the check of a Low-lane MR after merge (row 1).
type Verification struct {
	Open     bool    `json:"open"`
	Verifier *Person `json:"verifier"`
}

// MrSnapshot is the MR at one moment, built from its events. The only input of DeriveState.
type MrSnapshot struct {
	Status MrStatus `json:"status"`
	Draft  bool     `json:"draft"`
	// Lane is an input from the lanes component.
	Lane Lane `json:"lane"`
	// Verification is row 1. Nil, or Open false, when no verification is waiting.
	Verification *Verification `json:"verification"`
	// AccountableHuman nil: opened by a service account with no assignee ("Needs owner", UC-04 E5).
	AccountableHuman *Person  `json:"accountableHuman"`
	Pipeline         Pipeline `json:"pipeline"`
	HasConflicts     bool     `json:"hasConflicts"`
	// AiChecksEnabled is false before Phase 2: rows 5 and 6 then look at the pipeline and merge conflicts only.
	AiChecksEnabled bool `json:"aiChecksEnabled"`
	// Urgent: an urgent MR skips the AI parts of rows 5 and 6 (UC-16 A3).
	Urgent bool `json:"urgent"`
	// AiReviewRunning: the AI review is running and within its time limit.
	AiReviewRunning  bool `json:"aiReviewRunning"`
	AiFindingsOpen   int  `json:"aiFindingsOpen"`
	HasEvidenceBlock bool `json:"hasEvidenceBlock"`
	// Reviewers are the named reviewers: GitLab's individual reviewers, or else the one Balto named.
	Reviewers []SnapshotReviewer `json:"reviewers"`
	// ApprovalsStillRequired nil: unknown, then every named reviewer must approve.
	ApprovalsStillRequired *int `json:"approvalsStillRequired"`
}

// Derived is the state and the holder deriveState gives.
type Derived struct {
	State  MrState `json:"state"`
	Holder Holder  `json:"holder"`
}
