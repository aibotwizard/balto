package app

// Turns stored documents into what the API returns. Nothing here decides anything: the state, the
// holder and the working minutes were worked out by the core. Legacy http/views.ts (teamView is in
// teams.go).

import (
	"context"
	"fmt"
	"math"
	"strings"
	"time"

	"balto/internal/domain/clock"
	"balto/internal/domain/core"
	"balto/internal/domain/timeline"
	"balto/internal/store"
)

// ViewerFacts decide the viewer's own actions (UC-06): their projects, and whether they are on
// time off or a non-working day.
type ViewerFacts struct {
	ProjectIDs    []string
	Off           bool
	ReviewWindows bool
}

// ViewContext is what the views read. Hours comes from the calendar: every clock counts the holder's own working hours.
type ViewContext struct {
	Now        time.Time
	Members    []core.MemberDoc
	Projects   []core.ProjectDoc
	Hours      clock.WorkingHoursLookup
	Agreements []core.PublishedAgreement
	// ViewerID is "" for no viewer.
	ViewerID string
	Viewer   *ViewerFacts
	// Checking is UC-06 E3: the MRs a member asked to have looked at again in the last two minutes.
	Checking map[string]bool
}

func (ctx *ViewContext) clockInput() core.ClockInput {
	return core.ClockInput{Hours: ctx.Hours, Agreements: ctx.Agreements, Now: ctx.Now}
}

// HolderView is the HolderView schema.
type HolderView struct {
	Kind      timeline.HolderKind `json:"kind"`
	Names     []string            `json:"names"`
	MemberIDs []string            `json:"memberIds"`
}

// CommitmentView is UC-07 A1: the commitment a reviewer who holds the MR made in this round.
type CommitmentView struct {
	By          string `json:"by"`
	PromisedFor string `json:"promisedFor"`
	Mine        bool   `json:"mine"`
}

// UrgentView is UC-08 A2: the urgent mark with its reason.
type UrgentView struct {
	Reason *timeline.UrgentReason `json:"reason"`
}

// NobodyEligibleView is UC-05 E1: who is back first and when.
type NobodyEligibleView struct {
	BackFirstName *string `json:"backFirstName"`
	BackAt        *string `json:"backAt"`
}

// MrSummary is the MrSummary schema.
type MrSummary struct {
	ID                    string              `json:"id"`
	ProjectID             string              `json:"projectId"`
	ProjectName           string              `json:"projectName"`
	Reference             string              `json:"reference"`
	Title                 string              `json:"title"`
	WebURL                string              `json:"webUrl"`
	State                 timeline.MrState    `json:"state"`
	Holder                HolderView          `json:"holder"`
	HeldWorkingMinutes    *int                `json:"heldWorkingMinutes"`
	ResponseTargetMinutes *int                `json:"responseTargetMinutes"`
	ResponseMinutesLeft   *int                `json:"responseMinutesLeft"`
	ReviewStartedBy       []string            `json:"reviewStartedBy"`
	AuthorName            string              `json:"authorName"`
	AgentAuthored         bool                `json:"agentAuthored"`
	Draft                 bool                `json:"draft"`
	Pipeline              timeline.Pipeline   `json:"pipeline"`
	ChangedLines          *int                `json:"changedLines"`
	JiraKey               *string             `json:"jiraKey"`
	Commitment            *CommitmentView     `json:"commitment"`
	SnoozedUntil          *string             `json:"snoozedUntil"`
	HandOffs              int                 `json:"handOffs"`
	Mine                  bool                `json:"mine"`
	NextAction            *core.NextAction    `json:"nextAction"`
	NudgedAt              *string             `json:"nudgedAt"`
	ReminderHeld          bool                `json:"reminderHeld"`
	CouldNotReach         *string             `json:"couldNotReach"`
	Urgent                *UrgentView         `json:"urgent"`
	AnsweredBy            []string            `json:"answeredBy"`
	GitlabUpdatedAt       string              `json:"gitlabUpdatedAt"`
	LastSeenAt            string              `json:"lastSeenAt"`
	Checking              bool                `json:"checking"`
	LastSeenBy            *string             `json:"lastSeenBy"`
	Stale                 bool                `json:"stale"`
	EnteredByHand         *string             `json:"enteredByHand"`
	ReviewerReason        *string             `json:"reviewerReason"`
	NobodyEligible        *NobodyEligibleView `json:"nobodyEligible"`
	AllowedActions        []string            `json:"allowedActions"`
}

func countText(n int, one, many string) string {
	if n == 1 {
		return fmt.Sprintf("%d %s", n, one)
	}
	return fmt.Sprintf("%d %s", n, many)
}

func intOr0(n *int) int {
	if n == nil {
		return 0
	}
	return *n
}

// reviewerReason is UC-05 step 5 and notes: why the named reviewer has this MR, in one sentence.
// The numbers are the reviews assigned when the pick was made, never how fast anyone reviews.
func reviewerReason(mr *core.MergeRequestDoc, ctx *ViewContext) *string {
	if !mr.Open {
		return nil
	}
	named := []timeline.Person{}
	for _, p := range mr.Reviewers {
		if p.MemberID != nil {
			named = append(named, p)
		}
	}
	// With every partner reviewing, a partner reads their own reason.
	var reviewer *timeline.Person
	for i := range named {
		if *named[i].MemberID == ctx.ViewerID {
			reviewer = &named[i]
			break
		}
	}
	if reviewer == nil && len(named) > 0 {
		reviewer = &named[0]
	}
	if reviewer == nil {
		return nil
	}
	var how *core.AssignedReviewer
	for i := range mr.Assigned {
		if mr.Assigned[i].MemberID == *reviewer.MemberID {
			how = &mr.Assigned[i]
			break
		}
	}
	if how == nil {
		return nil
	}
	you := *reviewer.MemberID == ctx.ViewerID
	first := func(id *string) *string {
		if m := memberInP(ctx.Members, id); m != nil {
			return &m.FirstName
		}
		return nil
	}
	name := reviewer.Name
	if n := first(reviewer.MemberID); n != nil {
		name = *n
	}
	either := func(a, b string) string {
		if you {
			return a
		}
		return b
	}
	or := func(s *string, fallback string) string {
		if s == nil {
			return fallback
		}
		return *s
	}
	load := fmt.Sprintf("%s today, %d this week", countText(intOr0(how.AssignedToday), "review", "reviews"), intOr0(how.AssignedLastFiveWorkingDays))
	text := func(s string) *string { return &s }
	if how.Cause != nil {
		switch *how.Cause {
		case core.AssignedTaken:
			return text(either("You took it.", name+" took it."))
		case core.AssignedReassigned:
			return text(fmt.Sprintf("%s reassigned it to %s.", or(first(how.From), "The author"), either("you", name)))
		case core.AssignedHandedOff:
			return text(fmt.Sprintf("%s handed it off to %s.", or(first(how.From), "The earlier reviewer"), either("you", name)))
		}
	}
	if how.Route == core.RouteChosenByAuthor {
		return text(either("You were set as reviewer in GitLab.", name+" was set as reviewer in GitLab."))
	}
	if how.Route == core.RouteAnyone {
		return text(either("You are next.", name+": "+load))
	}
	via := how.Via
	if via == nil {
		return nil
	}
	if how.Route == core.RouteSparringPartner {
		whose := or(first(&via.LeadID), "the lead") + "'s"
		if via.LeadID == ctx.ViewerID {
			whose = "your"
		}
		role := "sparring partner for this MR"
		if via.General {
			role = "general sparring partner"
		} else if via.Label != nil && *via.Label != "" {
			role = "sparring partner on " + *via.Label
		}
		return text(fmt.Sprintf("%s %s %s.", either("You are", name+" is"), whose, role))
	}
	if how.Route == core.RoutePool {
		return text(fmt.Sprintf("%s in the pool for %s.", either("You are", name+" is"), or(via.Label, "this MR")))
	}
	// A stand-in: the next developer covers this MR, and the plan keeps its people (UC-05 A7, A11).
	covers := first(via.StandInFor)
	why := "standing in: nobody in the pool was free"
	if covers != nil {
		why = "standing in for " + *covers
	}
	if you {
		onThis := ""
		if covers != nil {
			onThis = " on this MR"
		}
		return text(fmt.Sprintf("You are %s%s. You are next: %s.", why, onThis, load))
	}
	return text(fmt.Sprintf("%s is %s. %s: %s", name, why, name, load))
}

// nobodyEligible is UC-05 E1: who is back first and when, while nobody is eligible.
func nobodyEligible(mr *core.MergeRequestDoc, ctx *ViewContext) *NobodyEligibleView {
	if !mr.Open || mr.State == nil || *mr.State != timeline.StateNeedsReviewer || mr.NoReviewer == nil || mr.NoReviewer.Reason != "nobody_eligible" {
		return nil
	}
	back := memberInP(ctx.Members, mr.NoReviewer.BackFirst)
	if back == nil {
		return &NobodyEligibleView{}
	}
	return &NobodyEligibleView{BackFirstName: &back.FirstName, BackAt: mr.NoReviewer.BackAt}
}

func makeHolderView(holder *timeline.Holder) HolderView {
	if holder == nil || holder.Kind == timeline.HolderNone {
		return HolderView{Kind: timeline.HolderNone, Names: []string{}, MemberIDs: []string{}}
	}
	switch holder.Kind {
	case timeline.HolderAuthor:
		view := HolderView{Kind: holder.Kind, Names: []string{}, MemberIDs: []string{}}
		if holder.Person != nil {
			view.Names = append(view.Names, holder.Person.Name)
			if holder.Person.MemberID != nil {
				view.MemberIDs = append(view.MemberIDs, *holder.Person.MemberID)
			}
		}
		return view
	case timeline.HolderReviewers:
		view := HolderView{Kind: holder.Kind, Names: []string{}, MemberIDs: []string{}}
		for _, p := range holder.People {
			view.Names = append(view.Names, p.Name)
			if p.MemberID != nil {
				view.MemberIDs = append(view.MemberIDs, *p.MemberID)
			}
		}
		return view
	}
	return HolderView{Kind: holder.Kind, Names: []string{}, MemberIDs: []string{}}
}

// HolderLabel is the holder as the timeline names it.
func HolderLabel(holder timeline.Holder) string {
	switch holder.Kind {
	case timeline.HolderAuthor:
		if holder.Person != nil {
			return holder.Person.Name
		}
		return ""
	case timeline.HolderReviewers:
		names := []string{}
		for _, p := range holder.People {
			names = append(names, p.Name)
		}
		return strings.Join(names, ", ")
	case timeline.HolderAutomation:
		return "Pipeline"
	case timeline.HolderNobody:
		return "Nobody"
	}
	return ""
}

// heldMinutes is how long the current holder has held the MR, in their working minutes, up to now.
func heldMinutes(mr *core.MergeRequestDoc, ctx *ViewContext) *int {
	if len(mr.Timeline) == 0 || mr.Holder == nil {
		return nil
	}
	current := mr.Timeline[len(mr.Timeline)-1]
	if current.EndedAt != nil {
		return nil
	}
	var holderID *string
	switch mr.Holder.Kind {
	case timeline.HolderAuthor:
		if mr.Holder.Person != nil {
			holderID = mr.Holder.Person.MemberID
		}
	case timeline.HolderReviewers:
		if len(mr.Holder.People) > 0 {
			holderID = mr.Holder.People[0].MemberID
		}
	default:
		return nil
	}
	who := "outside"
	if holderID != nil {
		who = *holderID
	}
	minutes := int(math.Floor(clock.CreateWorkingClock(ctx.Hours).WorkingMinutesBetween(who, current.StartedAt, iso(ctx.Now))))
	return &minutes
}

// allowedActions are the actions the viewer may take on the MR. The app shows these and decides
// nothing: the steps of an MR entered by hand (UC-26), and the review queue's own actions (UC-06).
func allowedActions(mr *core.MergeRequestDoc, ctx *ViewContext, stale bool) []string {
	actions := []string{}
	for _, step := range StepsAllowed(mr) {
		actions = append(actions, "step:"+string(step))
	}
	if !mr.Open || ctx.ViewerID == "" {
		return actions
	}
	holds := holdsReview(mr, ctx.ViewerID)
	// UC-06 steps 3 and E3: the review happens in GitLab; "I reviewed it" asks for a fresh look.
	if holds {
		actions = append(actions, "review_in_gitlab")
		// UC-07: one commitment per round; "Can't review"; and a snooze for a member with review windows.
		if core.CommitmentOf(mr, ctx.ViewerID) == nil {
			actions = append(actions, "commit")
		}
		actions = append(actions, "cant_review")
		if ctx.Viewer != nil && ctx.Viewer.ReviewWindows && snoozedUntil(mr, ctx) == nil {
			actions = append(actions, "snooze")
		}
	}
	// A fresh look is asked of the extensions. An MR entered by hand is read by none: its steps are recorded on the card (UC-26).
	if holds && mr.EnteredBy == nil {
		actions = append(actions, "i_reviewed_it")
	}
	if stale && mr.EnteredBy == nil {
		actions = append(actions, "check_now") // UC-04 E3
	}
	if ctx.Viewer != nil && core.TakeRefusalFor(mr, core.Taker{ID: ctx.ViewerID, ProjectIDs: ctx.Viewer.ProjectIDs, Off: ctx.Viewer.Off}, ctx.clockInput()) == "" {
		actions = append(actions, "take") // UC-06 A4, A5
	}
	// UC-08, UC-10: the author's own actions.
	if core.AnswersFor(mr, ctx.ViewerID) {
		input := ctx.clockInput()
		if core.NudgeRefusalFor(mr, ctx.ViewerID, input) == "" {
			actions = append(actions, "nudge")
		}
		if core.ReassignRefusalFor(mr, ctx.ViewerID, input) == "" {
			actions = append(actions, "reassign")
		}
		if core.CanMarkUrgent(mr, ctx.ViewerID) {
			actions = append(actions, "mark_urgent")
		}
		if core.CanHandBack(mr, ctx.ViewerID) {
			actions = append(actions, "hand_back")
		}
	}
	return actions
}

// snoozedUntil is UC-07 A2: until when the viewer hid this MR from their own queue. Nobody else is told.
func snoozedUntil(mr *core.MergeRequestDoc, ctx *ViewContext) *string {
	if ctx.ViewerID == "" || !holdsReview(mr, ctx.ViewerID) {
		return nil
	}
	for _, s := range mr.Snoozes {
		if s.MemberID == ctx.ViewerID {
			if s.Until > iso(ctx.Now) {
				until := s.Until
				return &until
			}
			return nil
		}
	}
	return nil
}

// MakeMrSummary is legacy mrSummary.
func MakeMrSummary(mr *core.MergeRequestDoc, ctx *ViewContext) MrSummary {
	stale := mr.Open && !IsFreshEnough(mr.LastSeenAt, ctx.Now)
	first := func(id *string, name string) string {
		if m := memberInP(ctx.Members, id); m != nil {
			return m.FirstName
		}
		return name
	}
	firstNames := func(people []timeline.Person) []string {
		out := []string{}
		for _, p := range people {
			out = append(out, first(p.MemberID, p.Name))
		}
		return out
	}
	projectName := ""
	for _, p := range ctx.Projects {
		if p.ID == mr.ProjectID {
			projectName = p.Name
			break
		}
	}
	state := timeline.StateDraft
	if mr.State != nil {
		state = *mr.State
	}
	var commitment *CommitmentView
	if promise := core.StandingCommitment(mr); promise != nil {
		// UC-07 A1: the author sees the commitment. A promise, not a speed.
		commitment = &CommitmentView{By: first(&promise.MemberID, "The reviewer"), PromisedFor: promise.PromisedFor, Mine: promise.MemberID == ctx.ViewerID}
	}
	waiting := mr.Open && state == timeline.StateWaitingForReview
	reviewStartedBy := []string{}
	if waiting {
		reviewStartedBy = firstNames(mr.ReviewStarted)
	}
	answeredBy := []string{}
	if mr.Open && state == timeline.StateWithAuthor {
		answeredBy = firstNames(mr.AnsweredBy)
	}
	mine := core.AnswersFor(mr, ctx.ViewerID)
	var nextAction *core.NextAction
	if next := core.NextActionOf(mr, ctx.ViewerID, ctx.clockInput()); next != "" {
		nextAction = &next
	}
	var nudgedAt *string
	if nudge := core.NudgeOfThisWait(mr); nudge != nil {
		nudgedAt = &nudge.At
	}
	var couldNotReach *string
	if unreached := core.UnreachedHolder(mr); mine && unreached != "" {
		couldNotReach = ptr(first(&unreached, "The reviewer"))
	}
	var urgent *UrgentView
	if mr.Open && mr.Urgent != nil {
		urgent = &UrgentView{Reason: mr.Urgent.Reason}
	}
	var lastSeenBy, enteredByHand *string
	if seenBy := memberInP(ctx.Members, mr.LastSeenBy); seenBy != nil {
		lastSeenBy = ptr(memberName(seenBy))
	}
	if enteredBy := memberInP(ctx.Members, mr.EnteredBy); enteredBy != nil {
		enteredByHand = ptr(memberName(enteredBy))
	}
	return MrSummary{
		ID:          mr.ID,
		ProjectID:   mr.ProjectID,
		ProjectName: projectName,
		Reference:   fmt.Sprintf("!%d", mr.GitlabIid),
		Title:       mr.Title,
		WebURL:      mr.WebURL,
		State:       state,
		Holder:      makeHolderView(mr.Holder),
		// UC-03 step 4: the version in force when the review was requested, not today's.
		HeldWorkingMinutes:    heldMinutes(mr, ctx),
		ResponseTargetMinutes: core.ResponseTargetOf(mr, ctx.Agreements),
		ResponseMinutesLeft:   core.ResponseMinutesLeft(mr, ctx.clockInput(), ctx.ViewerID),
		ReviewStartedBy:       reviewStartedBy,
		AuthorName:            mr.AuthorName,
		AgentAuthored:         mr.AgentAuthored,
		Draft:                 mr.Draft,
		Pipeline:              mr.Pipeline,
		ChangedLines:          mr.ChangedLines,
		JiraKey:               mr.JiraKey,
		Commitment:            commitment,
		SnoozedUntil:          snoozedUntil(mr, ctx),
		HandOffs:              len(mr.HandOffs),
		// UC-08, UC-10: for the author, whose move it is and the one thing that moves it.
		Mine:       mine,
		NextAction: nextAction,
		NudgedAt:   nudgedAt,
		// UC-09 E2: a reminder waits for a fresh look. UC-09 E1: for the author, the reviewer no channel reached.
		ReminderHeld:    stale && mr.ReminderHeldSince != nil && *mr.ReminderHeldSince != "",
		CouldNotReach:   couldNotReach,
		Urgent:          urgent,
		AnsweredBy:      answeredBy,
		GitlabUpdatedAt: mr.GitlabUpdatedAt,
		LastSeenAt:      mr.LastSeenAt,
		Checking:        mr.Open && mr.EnteredBy == nil && ctx.Checking[mr.ID],
		LastSeenBy:      lastSeenBy,
		Stale:           stale,
		EnteredByHand:   enteredByHand,
		ReviewerReason:  reviewerReason(mr, ctx),
		NobodyEligible:  nobodyEligible(mr, ctx),
		AllowedActions:  allowedActions(mr, ctx, stale),
	}
}

// MrPlanView is the reviewPlan of the MergeRequest schema.
type MrPlanView struct {
	ID         *string         `json:"id"`
	Label      *string         `json:"label"`
	Mode       core.ReviewMode `json:"mode"`
	General    bool            `json:"general"`
	AssignedAs core.ReviewMode `json:"assignedAs"`
}

// IntervalView is an interval of the MR's timeline.
type IntervalView struct {
	State          timeline.MrState `json:"state"`
	HolderLabel    string           `json:"holderLabel"`
	StartedAt      string           `json:"startedAt"`
	EndedAt        *string          `json:"endedAt"`
	WorkingMinutes int              `json:"workingMinutes"`
	Round          int              `json:"round"`
}

// MergeRequestView is the MergeRequest schema.
type MergeRequestView struct {
	Summary           MrSummary          `json:"summary"`
	ReviewPlan        *MrPlanView        `json:"reviewPlan"`
	SuggestSparring   bool               `json:"suggestSparring"`
	Round             int                `json:"round"`
	NeedsOwner        bool               `json:"needsOwner"`
	AuthorOutsideTeam bool               `json:"authorOutsideTeam"`
	AiFindings        *core.MrAiFindings `json:"aiFindings"` // counts only, never the findings
	Timeline          []IntervalView     `json:"timeline"`
}

// MakeMrDetail is legacy mrDetail.
func MakeMrDetail(mr *core.MergeRequestDoc, ctx *ViewContext, plan CardPlan) MergeRequestView {
	var reviewPlan *MrPlanView
	if a := plan.Applied; a != nil {
		assignedAs := core.ModeAnyone
		if a.Rule != nil {
			assignedAs = a.Rule.Mode
		}
		reviewPlan = &MrPlanView{ID: a.PlanID, Label: a.Label, Mode: a.Mode, General: a.General, AssignedAs: assignedAs}
	}
	intervals := []IntervalView{}
	for _, i := range mr.Timeline {
		intervals = append(intervals, IntervalView{State: i.State, HolderLabel: HolderLabel(i.Holder), StartedAt: i.StartedAt, EndedAt: i.EndedAt, WorkingMinutes: i.WorkingMinutes, Round: i.Round})
	}
	return MergeRequestView{
		Summary: MakeMrSummary(mr, ctx), ReviewPlan: reviewPlan, SuggestSparring: plan.SuggestSparring, Round: mr.Round,
		NeedsOwner: mr.NeedsOwner, AuthorOutsideTeam: mr.AuthorOutsideTeam, AiFindings: mr.AiFindings, Timeline: intervals,
	}
}

// ------------------------------------------------------------------ reads for the HTTP layer
// The HTTP layer never touches the store (internal/archtest): these are its reads.

// TeamOpenMergeRequests are the open MRs of a team.
func TeamOpenMergeRequests(ctx context.Context, d *Deps, teamID string) ([]core.MergeRequestDoc, error) {
	return store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{store.F("teamId", store.Eq, teamID), store.F("open", store.Eq, true)})
}

// GetMergeRequest is an MR by its id, nil when absent. The caller checks the team.
func GetMergeRequest(ctx context.Context, d *Deps, id string) (*core.MergeRequestDoc, error) {
	return store.Get[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, id)
}

// MergeRequestByURL is the team's MR with this GitLab address, nil when Balto does not know it.
func MergeRequestByURL(ctx context.Context, d *Deps, teamID, url string) (*core.MergeRequestDoc, error) {
	found, err := store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{store.F("teamId", store.Eq, teamID), store.F("webUrl", store.Eq, url)})
	if err != nil || len(found) == 0 {
		return nil, err
	}
	return &found[0], nil
}

// TeamVersion is the team's version for the screens' polling, and the team. 0 and nil when absent.
func TeamVersion(ctx context.Context, d *Deps, teamID string) (int, *core.TeamDoc, error) {
	team, err := store.Get[core.TeamDoc](ctx, d.Store, core.CTeams, teamID)
	if err != nil || team == nil {
		return 0, team, err
	}
	return team.Version, team, nil
}

// MemberAPITokens are the API tokens of a member.
func MemberAPITokens(ctx context.Context, d *Deps, memberID string) ([]core.ApiTokenDoc, error) {
	return store.Query[core.ApiTokenDoc](ctx, d.Store, core.CApiTokens, []store.Filter{store.F("memberId", store.Eq, memberID)})
}

// TeamReaderReports are the reports of readers out of date of a team (UC-24 E2).
func TeamReaderReports(ctx context.Context, d *Deps, teamID string) ([]core.ReaderReportDoc, error) {
	return store.Query[core.ReaderReportDoc](ctx, d.Store, core.CReaderReports, []store.Filter{store.F("teamId", store.Eq, teamID)})
}

// CurrentMember is the member as stored now, or the given one when it is gone.
func CurrentMember(ctx context.Context, d *Deps, member *core.MemberDoc) (*core.MemberDoc, error) {
	fresh, err := store.Get[core.MemberDoc](ctx, d.Store, core.CMembers, member.ID)
	if err != nil {
		return nil, err
	}
	if fresh == nil {
		return member, nil
	}
	return fresh, nil
}
