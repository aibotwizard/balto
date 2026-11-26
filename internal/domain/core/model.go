// Package core holds Balto's pure rules and the shapes of its stored documents (C4, section 5).
// Pure: no database, no network, no reading the current time.
package core

import (
	"balto/internal/domain/clock"
	"balto/internal/domain/timeline"
)

// The collections. Each table of C4 section 5 is a collection.
// Times are ISO 8601 strings in UTC, so the store compares and sorts them as text.
const (
	CTeams               = "teams"
	CMembers             = "members"
	CMemberTokens        = "memberTokens" // id is the hash of the member token
	CDeviceLinks         = "deviceLinks"  // id is the hash of the device link's secret
	CAvatars             = "avatars"
	CApiTokens           = "apiTokens" // id is the hash of the token
	CTokenExclusions     = "tokenExclusions"
	CProjects            = "projects"
	CProjectKeys         = "projectKeys" // key documents: one team per GitLab address and path
	CMergeRequests       = "mergeRequests"
	CRawEvents           = "rawEvents" // append-only; id is the dedupe key
	CFreshLooks          = "freshLooks"
	CReaderReports       = "readerReports"
	CAudit               = "auditEntries"
	CConnectRequests     = "connectRequests"
	CTimeOff             = "timeOff"
	CTeamHolidays        = "teamHolidays"        // id is the team and the day: one holiday per day
	CAgreementVersions   = "agreementVersions"   // id is the team and the version; the one draft is the team and "draft"
	CReviewerAssignments = "reviewerAssignments" // id is the MR and the member: one assignment of an MR to a person
	CReviewPlans         = "reviewPlans"
	CReviewPlanKeys      = "reviewPlanKeys" // key documents: one active plan per ticket, one plan per MR
	CReminders           = "reminders"      // the job queue of the ladder: id is the MR and the reminder's key
	CNotifications       = "notifications"  // id is the reminder's: one notification per reminder
)

// MemberRole is a member's role in the team.
type MemberRole string

const (
	RoleAdmin  MemberRole = "admin"
	RoleMember MemberRole = "member"
)

// MemberStatus is whether a member is in the team.
type MemberStatus string

const (
	MemberActive  MemberStatus = "active"
	MemberRemoved MemberStatus = "removed"
)

// TokenRight is a right of an API token.
type TokenRight string

const (
	RightSync TokenRight = "sync"
	RightRead TokenRight = "read"
)

// WhoMayAddProjects is the team's rule for adding projects.
type WhoMayAddProjects string

const (
	AnyMember  WhoMayAddProjects = "any_member"
	AdminsOnly WhoMayAddProjects = "admins_only"
)

// AddressProposal is a member's proposal of the team's GitLab or Jira address.
type AddressProposal struct {
	Kind       string `json:"kind"` // gitlab | jira
	Address    string `json:"address"`
	ProposedBy string `json:"proposedBy"`
}

// TeamDoc is a team.
type TeamDoc struct {
	ID                 string            `json:"id"`
	Name               string            `json:"name"`
	GitlabURL          *string           `json:"gitlabUrl"`
	JiraURL            *string           `json:"jiraUrl"`
	AiReviewerUsername *string           `json:"aiReviewerUsername"`
	WhoMayAddProjects  WhoMayAddProjects `json:"whoMayAddProjects"`
	AddressProposal    *AddressProposal  `json:"addressProposal"`
	// Version is raised on every change a screen should pick up. Open screens poll it.
	Version   int    `json:"version"`
	CreatedAt string `json:"createdAt"`
	// JoinSecretHash is the hash of the secret of the team's join link. The secret itself is never stored.
	JoinSecretHash string `json:"joinSecretHash"`
	// JoinLinkChangedAt lets a device see that its saved link is stale.
	JoinLinkChangedAt string `json:"joinLinkChangedAt"`
}

// MemberDoc is a member of a team.
type MemberDoc struct {
	ID                    string       `json:"id"`
	TeamID                string       `json:"teamId"`
	FirstName             string       `json:"firstName"`
	LastName              string       `json:"lastName"`
	Role                  MemberRole   `json:"role"`
	Status                MemberStatus `json:"status"`
	GitlabUsername        *string      `json:"gitlabUsername"`
	ProjectIDs            []string     `json:"projectIds"`
	ExtensionLastReportAt *string      `json:"extensionLastReportAt"`
	CreatedAt             string       `json:"createdAt"`
	// AvatarID is the member's avatar in the avatars collection, or null.
	AvatarID *string `json:"avatarId"`
	// WorkingPattern is UC-12 step 2. Absent until the member saves one: Monday to Friday, 09:00 to 17:00 applies meanwhile.
	WorkingPattern *clock.WorkingPattern `json:"workingPattern,omitempty"`
	// EarlierPatterns are the patterns before each change, so a rebuilt timeline keeps the hours that applied then.
	EarlierPatterns []clock.EarlierPattern `json:"earlierPatterns,omitempty"`
	// ReviewWindows is UC-12 A4: times at which non-urgent notifications arrive, in Bern time.
	ReviewWindows []string `json:"reviewWindows,omitempty"`
	// AtCapacitySince is UC-12 A3: working, but no new reviews as next developer.
	AtCapacitySince *string `json:"atCapacitySince,omitempty"`
	// AtCapacityConfirmedAt is UC-12 E3: when the member last confirmed At capacity.
	AtCapacityConfirmedAt *string `json:"atCapacityConfirmedAt,omitempty"`
	// LastReviewAssignedAt is UC-05 step 3: when a review was last assigned to the member, for the order of the next developer.
	LastReviewAssignedAt *string `json:"lastReviewAssignedAt,omitempty"`
	// GeneralPartner is UC-22 A11: the member's standing partner for the tickets they lead that have no review plan.
	GeneralPartner *GeneralPartner `json:"generalPartner,omitempty"`
}

// GeneralPartner is a member's standing sparring partner (UC-22 A11).
type GeneralPartner struct {
	MemberID         string  `json:"memberId"`
	AskedAt          string  `json:"askedAt"`
	AcceptedAt       *string `json:"acceptedAt"`
	DeclinedAt       *string `json:"declinedAt"`
	OnlyWithSparring bool    `json:"onlyWithSparring"`
}

// MemberTokenDoc is a device's access as a member. The id is the hash of the token; the token itself is never stored.
type MemberTokenDoc struct {
	ID         string  `json:"id"`
	TeamID     string  `json:"teamId"`
	MemberID   string  `json:"memberId"`
	CreatedAt  string  `json:"createdAt"`
	LastUsedAt *string `json:"lastUsedAt"`
	RevokedAt  *string `json:"revokedAt"`
}

// DeviceLinkDoc is a one-time link that gives the same member a new member token. The id is the hash of its secret.
type DeviceLinkDoc struct {
	ID        string  `json:"id"`
	TeamID    string  `json:"teamId"`
	MemberID  string  `json:"memberId"`
	CreatedAt string  `json:"createdAt"`
	ExpiresAt string  `json:"expiresAt"`
	UsedAt    *string `json:"usedAt"`
}

// AvatarDoc is a member's picture.
type AvatarDoc struct {
	ID       string `json:"id"`
	TeamID   string `json:"teamId"`
	MemberID string `json:"memberId"`
	Mime     string `json:"mime"`
	// Data is the image, base64.
	Data      string `json:"data"`
	Sha256    string `json:"sha256"`
	CreatedAt string `json:"createdAt"`
}

// PlanPerson is a sparring partner or pool member of a plan. Pool members are not asked, so they have no answer.
type PlanPerson struct {
	MemberID     string  `json:"memberId"`
	AskedAt      string  `json:"askedAt"`
	AcceptedAt   *string `json:"acceptedAt"`
	DeclinedAt   *string `json:"declinedAt"`
	StandInFor   *string `json:"standInFor"`
	StandInUntil *string `json:"standInUntil"`
}

// RemovedPlanPerson was taken out of a plan because they left the project (UC-22 E3).
type RemovedPlanPerson struct {
	MemberID string `json:"memberId"`
	At       string `json:"at"`
}

// PlanStatus is whether a review plan is in force.
type PlanStatus string

const (
	PlanActive PlanStatus = "active"
	PlanEnded  PlanStatus = "ended"
)

// ReviewPlanDoc is UC-22: the lead's choice of who reviews a ticket, or one MR (C4, REVIEW_PLAN; the people are kept on the plan).
type ReviewPlanDoc struct {
	ID        string  `json:"id"`
	TeamID    string  `json:"teamId"`
	ProjectID string  `json:"projectId"`
	JiraKey   *string `json:"jiraKey"`
	// Title is UC-22 A5: for work without a Jira key.
	Title *string `json:"title"`
	// MergeRequestID is UC-22 A3: set on a plan for one MR only, which wins over the ticket's plan.
	MergeRequestID      *string             `json:"mergeRequestId"`
	LeadID              string              `json:"leadId"`
	Mode                ReviewMode          `json:"mode"`
	EveryPartnerReviews bool                `json:"everyPartnerReviews"`
	People              []PlanPerson        `json:"people"`
	Removed             []RemovedPlanPerson `json:"removed"`
	Status              PlanStatus          `json:"status"`
	StartedAt           string              `json:"startedAt"`
	EndedAt             *string             `json:"endedAt"`
	EndedBy             *string             `json:"endedBy"`
}

// TimeOffDoc is UC-12 step 3: days or part of a day a member is not working. The note is returned to its owner only.
type TimeOffDoc struct {
	ID          string  `json:"id"`
	TeamID      string  `json:"teamId"`
	MemberID    string  `json:"memberId"`
	StartsAt    string  `json:"startsAt"`
	EndsAt      string  `json:"endsAt"`
	PrivateNote *string `json:"privateNote"`
	CreatedAt   string  `json:"createdAt"`
	UpdatedAt   string  `json:"updatedAt"`
}

// TeamHolidayDoc is UC-12 A5: a public holiday or company day off. Clocks pause for everyone.
type TeamHolidayDoc struct {
	ID        string `json:"id"`
	TeamID    string `json:"teamId"`
	Day       string `json:"day"`
	Name      string `json:"name"`
	AddedBy   string `json:"addedBy"`
	CreatedAt string `json:"createdAt"`
}

// ApiTokenDoc is a member's secret for the public API. The id is the hash of the token.
type ApiTokenDoc struct {
	ID         string       `json:"id"`
	TeamID     string       `json:"teamId"`
	MemberID   string       `json:"memberId"`
	Name       string       `json:"name"`
	Rights     []TokenRight `json:"rights"`
	CreatedAt  string       `json:"createdAt"`
	ExpiresAt  string       `json:"expiresAt"`
	LastUsedAt *string      `json:"lastUsedAt"`
	RevokedAt  *string      `json:"revokedAt"`
}

// TokenExclusionDoc excludes a token's observations from a moment on.
type TokenExclusionDoc struct {
	ID           string `json:"id"`
	TeamID       string `json:"teamId"`
	ApiTokenID   string `json:"apiTokenId"`
	ExcludedFrom string `json:"excludedFrom"`
	DecidedBy    string `json:"decidedBy"`
	DecidedAt    string `json:"decidedAt"`
}

// HistoryImport is UC-01 step 8, E7: the latest progress of the 90-day history import.
type HistoryImport struct {
	Read      int    `json:"read"`
	Total     *int   `json:"total"`
	Done      bool   `json:"done"`
	By        string `json:"by"`
	UpdatedAt string `json:"updatedAt"`
}

// ProjectDoc is a GitLab project of a team.
type ProjectDoc struct {
	ID         string  `json:"id"`
	TeamID     string  `json:"teamId"`
	GitlabPath string  `json:"gitlabPath"`
	Name       string  `json:"name"`
	AddedBy    string  `json:"addedBy"`
	ArchivedAt *string `json:"archivedAt"`
	CreatedAt  string  `json:"createdAt"`
	// HistoryImport is absent until one starts.
	HistoryImport *HistoryImport `json:"historyImport,omitempty"`
}

// MrAiFindings are the counts of an MR's AI findings.
type MrAiFindings struct {
	Open     int `json:"open"`
	Answered int `json:"answered"`
}

// MrHealth are facts for the health checks, taken from GitLab's activity.
type MrHealth struct {
	ApprovedWithoutComments bool `json:"approvedWithoutComments"`
	ApprovedWithinAMinute   bool `json:"approvedWithinAMinute"`
}

// CouldNotReach is UC-09 E1: a holder a reminder could not reach on any channel.
type CouldNotReach struct {
	MemberID string `json:"memberId"`
	At       string `json:"at"`
}

// Nudge is UC-08 step 2: an author's nudge.
type Nudge struct {
	By string `json:"by"`
	At string `json:"at"`
}

// UrgentMark is UC-08 A2: the urgent mark, with its reason.
type UrgentMark struct {
	By     string                 `json:"by"`
	Reason *timeline.UrgentReason `json:"reason"`
	At     string                 `json:"at"`
}

// Snooze is UC-07 A2: until when a reviewer hid the MR from their own queue.
type Snooze struct {
	MemberID string `json:"memberId"`
	Until    string `json:"until"`
}

// MergeRequestDoc is an MR as Balto keeps it: derived from its events.
type MergeRequestDoc struct {
	ID        string `json:"id"`
	TeamID    string `json:"teamId"`
	ProjectID string `json:"projectId"`
	GitlabIid int    `json:"gitlabIid"`
	Title     string `json:"title"`
	WebURL    string `json:"webUrl"`
	// Open is false once merged or closed.
	Open bool `json:"open"`
	// State and Holder are null until the first observation has been processed.
	State                *timeline.MrState           `json:"state"`
	Holder               *timeline.Holder            `json:"holder"`
	Round                int                         `json:"round"`
	Timeline             []timeline.TimelineInterval `json:"timeline"`
	Accountable          *timeline.Person            `json:"accountable"`
	AuthorName           string                      `json:"authorName"`
	AgentAuthored        bool                        `json:"agentAuthored"`
	AuthorOutsideTeam    bool                        `json:"authorOutsideTeam"`
	NeedsOwner           bool                        `json:"needsOwner"`
	Draft                bool                        `json:"draft"`
	Pipeline             timeline.Pipeline           `json:"pipeline"`
	ChangedLines         *int                        `json:"changedLines"`
	JiraKey              *string                     `json:"jiraKey"`
	AiFindings           *MrAiFindings               `json:"aiFindings"`
	FirstResponseMinutes *int                        `json:"firstResponseMinutes"`
	TimeInReviewMinutes  int                         `json:"timeInReviewMinutes"`
	Health               MrHealth                    `json:"health"`
	ReadyAt              *string                     `json:"readyAt"`
	MergedAt             *string                     `json:"mergedAt"`
	LastSeenAt           string                      `json:"lastSeenAt"`
	LastSeenBy           *string                     `json:"lastSeenBy"`
	GitlabUpdatedAt      string                      `json:"gitlabUpdatedAt"`
	// EnteredBy is UC-26: the member who entered the MR by hand, while no extension has read it.
	EnteredBy *string `json:"enteredBy,omitempty"`
	// Reviewers are the named reviewers: GitLab's individual reviewers, or else the one Balto named.
	Reviewers []timeline.Person `json:"reviewers,omitempty"`
	// GitlabReviewers is UC-25 step 7: the usernames in GitLab's reviewer field at the latest observation, people only.
	GitlabReviewers []string `json:"gitlabReviewers,omitempty"`
	// ReviewStarted is UC-06 A3: named reviewers who started a review in GitLab and have not submitted it.
	ReviewStarted []timeline.Person `json:"reviewStarted,omitempty"`
	// AnsweredBy is UC-10 step 1: the named reviewers whose answer waits on the author.
	AnsweredBy []timeline.Person `json:"answeredBy,omitempty"`
	// LastActivityAt is UC-09 A1, A2: the latest push or comment GitLab reported.
	LastActivityAt *string `json:"lastActivityAt,omitempty"`
	// FirstSeenAt is when Balto first received anything about this MR. Nothing is planned for long before it.
	FirstSeenAt *string `json:"firstSeenAt,omitempty"`
	// ReminderHeldSince is UC-09 E2: since when a reminder waits for a fresh look.
	ReminderHeldSince *string `json:"reminderHeldSince,omitempty"`
	// CouldNotReach is UC-09 E1: holders a reminder could not reach on any channel.
	CouldNotReach []CouldNotReach `json:"couldNotReach,omitempty"`
	// Nudges is UC-08 step 2: the author's nudges, oldest first.
	Nudges []Nudge `json:"nudges,omitempty"`
	// Urgent is UC-08 A2: the urgent mark, with its reason. Counted, and visible to the team.
	Urgent *UrgentMark `json:"urgent,omitempty"`
	// Commitments is UC-07 A1: the commitments reviewers made, each with its round.
	Commitments []timeline.Commitment `json:"commitments,omitempty"`
	// HandOffs is UC-07: the hand-offs of this MR, oldest first. Two stop the reassigning (E2).
	HandOffs []timeline.HandOff `json:"handOffs,omitempty"`
	// Snoozes is UC-07 A2. Returned to that member only.
	Snoozes []Snooze `json:"snoozes,omitempty"`
	// AssignDueAt is UC-05: when the worker next tries to name a reviewer. Null unless the MR needs one.
	AssignDueAt *string `json:"assignDueAt,omitempty"`
	// NoReviewer is UC-05 E1: the last try found nobody, for the "Needs reviewer" interval that started at Since.
	NoReviewer *NoReviewer `json:"noReviewer,omitempty"`
	// Assigned is who was assigned this MR and how, with the load the pick was made on, for the reason line.
	Assigned []AssignedReviewer `json:"assigned,omitempty"`
	// ReviewPlanID is UC-22 step 5: the ticket plan the lead attached this MR to.
	ReviewPlanID *string `json:"reviewPlanId,omitempty"`
	// SourceBranch and TargetBranch are branch names, to see that an MR is stacked on an MR of a
	// ticket (UC-22 step 5). Empty for a hand entry.
	SourceBranch *string `json:"sourceBranch,omitempty"`
	TargetBranch *string `json:"targetBranch,omitempty"`
}

// NoReviewer is UC-05 E1: nobody could be named.
type NoReviewer struct {
	Since     string  `json:"since"`
	Reason    string  `json:"reason"` // nobody_eligible | no_agreement
	BackFirst *string `json:"backFirst"`
	BackAt    *string `json:"backAt"`
}

// AssignedCause is set when the member took the MR themselves (UC-06 A4, A5), or got it by a hand-off or a reassignment.
type AssignedCause string

const (
	AssignedTaken      AssignedCause = "taken"
	AssignedHandedOff  AssignedCause = "handed_off"
	AssignedReassigned AssignedCause = "reassigned"
)

// AssignedVia is the plan a pick followed, for the reason line.
type AssignedVia struct {
	PlanID     *string `json:"planId"`
	General    bool    `json:"general"`
	Label      *string `json:"label"`
	LeadID     string  `json:"leadId"`
	StandInFor *string `json:"standInFor"`
}

// AssignedReviewer is one assignment of the MR as the card explains it.
type AssignedReviewer struct {
	MemberID                    string        `json:"memberId"`
	Route                       ReviewerRoute `json:"route"`
	AssignedToday               *int          `json:"assignedToday"`
	AssignedLastFiveWorkingDays *int          `json:"assignedLastFiveWorkingDays"`
	// Cause is absent when Balto or the author named them.
	Cause *AssignedCause `json:"cause,omitempty"`
	// From is the reviewer who handed the MR off to this member (UC-07), or the author who reassigned it (UC-08).
	From *string `json:"from,omitempty"`
	// Via is absent under Anyone and when the author chose.
	Via *AssignedVia `json:"via,omitempty"`
}

// AssignmentCause is C4 section 1. Stored on the assignment and in the audit log.
type AssignmentCause string

const (
	CauseAuthorChose        AssignmentCause = "author_chose"
	CauseAutoAssigned       AssignmentCause = "auto_assigned"
	CauseHandedOff          AssignmentCause = "handed_off"
	CauseReassignedByAuthor AssignmentCause = "reassigned_by_author"
	CauseTaken              AssignmentCause = "taken"
	CauseHolderWentAway     AssignmentCause = "holder_went_away"
)

// ReviewerAssignmentDoc is one assignment of an MR to a reviewer (C4, REVIEWER_ASSIGNMENT).
// Reviews assigned are counted from these, never reviews finished.
type ReviewerAssignmentDoc struct {
	ID              string          `json:"id"`
	TeamID          string          `json:"teamId"`
	ProjectID       string          `json:"projectId"`
	MergeRequestID  string          `json:"mergeRequestId"`
	MemberID        string          `json:"memberId"`
	Route           ReviewerRoute   `json:"route"`
	Cause           AssignmentCause `json:"cause"`
	AssignedAt      string          `json:"assignedAt"`
	FirstResponseAt *string         `json:"firstResponseAt"`
	HandOffCount    int             `json:"handOffCount"`
}

// ReminderStatus is where a reminder is in its life.
type ReminderStatus string

const (
	ReminderScheduled   ReminderStatus = "scheduled"
	ReminderSending     ReminderStatus = "sending"
	ReminderSent        ReminderStatus = "sent"
	ReminderCancelled   ReminderStatus = "cancelled"
	ReminderSkipped     ReminderStatus = "skipped"
	ReminderSuperseded  ReminderStatus = "superseded"
	ReminderUndelivered ReminderStatus = "undelivered"
	ReminderDone        ReminderStatus = "done"
)

// ReminderHold is why a reminder has not been sent yet (UC-09 E2, the working hours, the daily cap, a failed delivery).
type ReminderHold string

const (
	HoldStale        ReminderHold = "stale"
	HoldWorkingHours ReminderHold = "working_hours"
	HoldCap          ReminderHold = "cap"
	HoldRetry        ReminderHold = "retry"
)

// ReminderDoc is one step of the ladder for one MR and one person (C4, REMINDER), and the job that
// sends it: SendAt is its due time and its ID the idempotency key. The worker takes it in a transaction.
type ReminderDoc struct {
	ID             string       `json:"id"`
	TeamID         string       `json:"teamId"`
	MergeRequestID string       `json:"mergeRequestId"`
	RecipientID    string       `json:"recipientId"`
	Step           ReminderStep `json:"step"`
	Key            string       `json:"key"`
	Urgent         bool         `json:"urgent"`
	// DueAt is the moment of the ladder.
	DueAt string `json:"dueAt"`
	// SendAt is when the worker next looks at it: DueAt, or later while it is held.
	SendAt    string         `json:"sendAt"`
	Status    ReminderStatus `json:"status"`
	Held      *ReminderHold  `json:"held"`
	Attempts  int            `json:"attempts"`
	CreatedAt string         `json:"createdAt"`
	UpdatedAt string         `json:"updatedAt"`
}

// NotificationDoc is one notification to one member (C4, NOTIFICATION). The inbox reads these.
type NotificationDoc struct {
	ID             string       `json:"id"`
	TeamID         string       `json:"teamId"`
	MemberID       string       `json:"memberId"`
	ReminderID     string       `json:"reminderId"`
	MergeRequestID string       `json:"mergeRequestId"`
	Step           ReminderStep `json:"step"`
	Urgent         bool         `json:"urgent"`
	// Channels are the channels that delivered it. Empty while no channel exists: it then waits in the app.
	Channels []string `json:"channels"`
	Status   string   `json:"status"` // sent | undelivered
	SentAt   string   `json:"sentAt"`
	// Day is the day in Bern time, for the daily cap.
	Day string `json:"day"`
}

// RawEventSource is where a raw event came from.
type RawEventSource string

const (
	SourceExtension   RawEventSource = "extension"
	SourceApiClient   RawEventSource = "api_client"
	SourceByHand      RawEventSource = "by_hand"
	SourceBaltoAction RawEventSource = "balto_action"
)

// RawEventDoc is an observation (GitlabUpdatedAt, Observation) or, for source balto_action, an action. Never changed.
type RawEventDoc struct {
	ID              string                  `json:"id"`
	TeamID          string                  `json:"teamId"`
	MergeRequestID  string                  `json:"mergeRequestId"`
	ReportedBy      string                  `json:"reportedBy"`
	ApiTokenID      *string                 `json:"apiTokenId"`
	ReceivedAt      string                  `json:"receivedAt"`
	Source          RawEventSource          `json:"source"`
	GitlabUpdatedAt string                  `json:"gitlabUpdatedAt,omitempty"`
	Observation     *timeline.MrObservation `json:"observation,omitempty"`
	Action          *timeline.BaltoAction   `json:"action,omitempty"`
}

// FreshLookDoc asks an extension to read an MR again.
type FreshLookDoc struct {
	ID             string  `json:"id"`
	TeamID         string  `json:"teamId"`
	ProjectID      string  `json:"projectId"`
	MergeRequestID string  `json:"mergeRequestId"`
	WebURL         string  `json:"webUrl"`
	ProjectPath    string  `json:"projectPath"`
	Iid            int     `json:"iid"`
	Reason         string  `json:"reason"` // missing_from_snapshot | before_reminder | member_asked
	WantedAt       string  `json:"wantedAt"`
	AnsweredAt     *string `json:"answeredAt"`
}

// ReaderReportDoc is an extension's report that its reader is out of date.
type ReaderReportDoc struct {
	ID            string  `json:"id"`
	TeamID        string  `json:"teamId"`
	GitlabVersion *string `json:"gitlabVersion"`
	ReaderVersion string  `json:"readerVersion"`
	Detail        string  `json:"detail"`
	ReportedBy    string  `json:"reportedBy"`
	ReportedAt    string  `json:"reportedAt"`
}

// AuditDoc is an entry of the audit log. Never changed.
type AuditDoc struct {
	ID     string         `json:"id"`
	TeamID string         `json:"teamId"`
	Target string         `json:"target"`
	Action string         `json:"action"`
	Cause  string         `json:"cause"`
	Detail map[string]any `json:"detail"`
	At     string         `json:"at"`
}

// AgreementVersionDoc is UC-03: a version of the working agreement. A published version is never
// changed. The draft of the next version is a row without a version number, kept for the admin who started it.
type AgreementVersionDoc struct {
	ID      string          `json:"id"`
	TeamID  string          `json:"teamId"`
	Version *int            `json:"version"`
	Values  AgreementValues `json:"values"`
	// Changes are what this version changed against the one before it. Empty for the first and for a draft.
	Changes     []AgreementChange `json:"changes"`
	PublishedAt *string           `json:"publishedAt"`
	PublishedBy *string           `json:"publishedBy"`
	DraftBy     *string           `json:"draftBy"`
	DraftSince  *string           `json:"draftSince"`
}
