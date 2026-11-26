package app

// Review plans (UC-22): the lead's choice of who reviews a ticket. A plan changes only who
// reviews; the response target, the reminders and the health checks stay the same. Balto does
// not decide which mode suits a ticket: the lead does. Legacy core/plans/plans.ts.

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"

	"balto/internal/domain/clock"
	"balto/internal/domain/core"
	"balto/internal/platform"
	"balto/internal/store"
)

const (
	planWeek      = 7 * 24 * time.Hour
	planMaxPeople = 20
)

var planLocalDate = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

// planNotFound is the same answer whether the thing does not exist or belongs to another team.
func planNotFound() *core.Refused {
	return core.Refuse(404, "not_found", "You do not have access to this.")
}

// memberName is a member's full name.
func memberName(m *core.MemberDoc) string { return m.FirstName + " " + m.LastName }

// memberIn finds a member by id, nil when absent.
func memberIn(members []core.MemberDoc, id string) *core.MemberDoc {
	for i := range members {
		if members[i].ID == id {
			return &members[i]
		}
	}
	return nil
}

// memberInP is memberIn for an optional id.
func memberInP(members []core.MemberDoc, id *string) *core.MemberDoc {
	if id == nil {
		return nil
	}
	return memberIn(members, *id)
}

func containsID(list []string, id string) bool {
	for _, x := range list {
		if x == id {
			return true
		}
	}
	return false
}

// compareText is JavaScript's a < b ? -1 : a > b ? 1 : 0.
func compareText(a, b string) int { return strings.Compare(a, b) }

// PlanPersonInput is a person the lead names.
type PlanPersonInput struct {
	MemberID     string  `json:"memberId"`
	StandInFor   *string `json:"standInFor"`
	StandInUntil *string `json:"standInUntil"`
}

// PlanChange is the ReviewPlanChange schema.
type PlanChange struct {
	Mode                core.ReviewMode   `json:"mode"`
	EveryPartnerReviews *bool             `json:"everyPartnerReviews"`
	People              []PlanPersonInput `json:"people"`
}

// PlanInput is the ReviewPlanInput schema.
type PlanInput struct {
	PlanChange
	ProjectID      string  `json:"projectId"`
	JiraKey        *string `json:"jiraKey"`
	Title          *string `json:"title"`
	MergeRequestID *string `json:"mergeRequestId"`
}

// ------------------------------------------------------------------------------------ data

// PlanData is everything the plan screens are built from. One load per request.
type PlanData struct {
	Now      time.Time
	Members  []core.MemberDoc
	Projects []core.ProjectDoc
	Plans    []core.ReviewPlanDoc
	Open     []core.MergeRequestDoc
	Calendar CalendarData
	// Agreements: the version in force now, newest first.
	Agreements []core.PublishedAgreement
}

// LoadPlanData loads the plan data of a team.
func LoadPlanData(ctx context.Context, d *Deps, teamID string) (*PlanData, error) {
	members, err := TeamMembers(ctx, d, teamID)
	if err != nil {
		return nil, err
	}
	projects, err := TeamProjects(ctx, d, teamID)
	if err != nil {
		return nil, err
	}
	plans, err := store.Query[core.ReviewPlanDoc](ctx, d.Store, core.CReviewPlans, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		return nil, err
	}
	open, err := store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{store.F("teamId", store.Eq, teamID), store.F("open", store.Eq, true)})
	if err != nil {
		return nil, err
	}
	agreements, err := PublishedAgreements(ctx, d, teamID)
	if err != nil {
		return nil, err
	}
	calendar, err := LoadCalendar(ctx, d, teamID, members)
	if err != nil {
		return nil, err
	}
	return &PlanData{Now: d.Now(), Members: members, Projects: projects, Plans: plans, Open: open, Calendar: calendar, Agreements: agreements}, nil
}

func agreementValuesOf(agreements []core.PublishedAgreement) core.AgreementValues {
	if len(agreements) > 0 {
		return agreements[0].Values
	}
	return core.DefaultAgreement
}

func ticketLimit(data *PlanData) int { return agreementValuesOf(data.Agreements).SparringTicketLimit }

// ------------------------------------------------------------------------------- candidates

// DateRange is time off as dates. Never the reason.
type DateRange struct {
	From  string `json:"from"`
	Until string `json:"until"`
}

// PartnerCandidate is someone the lead can name. Counts are tickets, never a speed; time off is dates, never a reason.
type PartnerCandidate struct {
	MemberID    string     `json:"memberId"`
	Name        string     `json:"name"`
	TicketCount int        `json:"ticketCount"`
	AtLimit     bool       `json:"atLimit"`
	Off         *DateRange `json:"off"`
	Proposed    bool       `json:"proposed"`
}

// PartnerCandidates is UC-22 step 3: everyone else allocated to the project, those on the fewest
// tickets first. The one Balto proposes is the first who is below the limit of tickets (E1) and
// has no time off in the next five working days, taken as the coming week.
func PartnerCandidates(data *PlanData, leadID, projectID string, skip []string) []PartnerCandidate {
	counts := core.TicketCounts(data.Plans)
	limit := ticketLimit(data)
	at := iso(data.Now)
	horizon := iso(data.Now.Add(planWeek))
	list := []PartnerCandidate{}
	for i := range data.Members {
		m := &data.Members[i]
		if m.Status != core.MemberActive || m.ID == leadID || !containsID(m.ProjectIDs, projectID) {
			continue
		}
		var entry *core.TimeOffDoc
		for j := range data.Calendar.TimeOff {
			t := &data.Calendar.TimeOff[j]
			if t.MemberID == m.ID && t.EndsAt > at && t.StartsAt < horizon && (entry == nil || t.StartsAt < entry.StartsAt) {
				entry = t
			}
		}
		var off *DateRange
		if entry != nil {
			dates := core.DescribeTimeOff(core.Range{StartsAt: entry.StartsAt, EndsAt: entry.EndsAt})
			off = &DateRange{From: dates.StartDate, Until: dates.EndDate}
		}
		count := counts[m.ID]
		list = append(list, PartnerCandidate{MemberID: m.ID, Name: memberName(m), TicketCount: count, AtLimit: count >= limit, Off: off})
	}
	held := func(c PartnerCandidate) int {
		if c.AtLimit || c.Off != nil {
			return 1
		}
		return 0
	}
	sort.SliceStable(list, func(i, j int) bool {
		a, b := list[i], list[j]
		if d := held(a) - held(b); d != 0 {
			return d < 0
		}
		if a.TicketCount != b.TicketCount {
			return a.TicketCount < b.TicketCount
		}
		if c := compareText(a.Name, b.Name); c != 0 {
			return c < 0
		}
		return compareText(a.MemberID, b.MemberID) < 0
	})
	for i := range list {
		if !list[i].AtLimit && list[i].Off == nil && !containsID(skip, list[i].MemberID) {
			list[i].Proposed = true
			break
		}
	}
	return list
}

// ------------------------------------------------------------------------------------ views

// PlanAnswer is how a person of a plan answered.
type PlanAnswer string

const (
	AnswerAsked    PlanAnswer = "asked"
	AnswerNone     PlanAnswer = "no_answer"
	AnswerAccepted PlanAnswer = "accepted"
	AnswerDeclined PlanAnswer = "declined"
	AnswerNotAsked PlanAnswer = "not_asked"
)

// PlanPersonView is a person of a plan as the screens show them.
type PlanPersonView struct {
	MemberID       string     `json:"memberId"`
	Name           string     `json:"name"`
	Answer         PlanAnswer `json:"answer"`
	AskedAt        string     `json:"askedAt"`
	OffUntil       *string    `json:"offUntil"`
	StandInForName *string    `json:"standInForName"`
	StandInUntil   *string    `json:"standInUntil"`
}

// PersonRef is a member and their name.
type PersonRef struct {
	MemberID string `json:"memberId"`
	Name     string `json:"name"`
}

// RemovedView is UC-22 E3: taken out because they left the project.
type RemovedView struct {
	Name string `json:"name"`
	At   string `json:"at"`
}

// PlanView is the ReviewPlan schema.
type PlanView struct {
	ID          string  `json:"id"`
	ProjectID   string  `json:"projectId"`
	ProjectName string  `json:"projectName"`
	JiraKey     *string `json:"jiraKey"`
	Title       *string `json:"title"`
	// Label is what the plan is called on a screen: the Jira key, the title, or the MR's reference.
	Label               string           `json:"label"`
	Scope               string           `json:"scope"`
	MergeRequestID      *string          `json:"mergeRequestId"`
	Lead                PersonRef        `json:"lead"`
	Mode                core.ReviewMode  `json:"mode"`
	EveryPartnerReviews bool             `json:"everyPartnerReviews"`
	People              []PlanPersonView `json:"people"`
	Removed             []RemovedView    `json:"removed"`
	Status              core.PlanStatus  `json:"status"`
	StartedAt           string           `json:"startedAt"`
	EndedAt             *string          `json:"endedAt"`
	// AssignedAs is how MRs are assigned right now. Anyone while a Sparring plan waits for an answer or a pool is too small.
	AssignedAs core.ReviewMode `json:"assignedAs"`
	// ProposedNext is UC-22 A2: whom Balto proposes after a partner declined or did not answer.
	ProposedNext *PersonRef  `json:"proposedNext"`
	OpenMrs      int         `json:"openMrs"`
	MyRole       *string     `json:"myRole"`
	MyAnswer     *PlanAnswer `json:"myAnswer"`
	CanEdit      bool        `json:"canEdit"`
}

func mayChange(plan *core.ReviewPlanDoc, actor *core.MemberDoc) bool {
	return plan.LeadID == actor.ID || actor.Role == core.RoleAdmin
}

func answerOf(plan *core.ReviewPlanDoc, person *core.PlanPerson, data *PlanData) PlanAnswer {
	if plan.Mode != core.ModeSparring {
		return AnswerNotAsked
	}
	if person.DeclinedAt != nil {
		return AnswerDeclined
	}
	if person.AcceptedAt != nil {
		return AnswerAccepted
	}
	if plan.Status != core.PlanActive || len(data.Agreements) == 0 {
		return AnswerAsked
	}
	agreement := data.Agreements[0]
	// UC-22 A2: no answer within the response target, counted in the partner's own working hours.
	waited := clock.CreateWorkingClock(HoursLookup(data.Calendar)).WorkingMinutesBetween(person.MemberID, person.AskedAt, iso(data.Now))
	if waited >= float64(core.ResponseTargetFor(agreement.Values, plan.ProjectID)) {
		return AnswerNone
	}
	return AnswerAsked
}

// offUntilOf is when a member is back, nil when they are working or never back (FAR_FUTURE).
func offUntilOf(member *core.MemberDoc, data CalendarData, now time.Time) *string {
	off := ReviewAvailabilityOf(member, data, now).OffUntil
	if off == nil || *off == clock.FarFuture {
		return nil
	}
	return off
}

// MakePlanView is legacy planView.
func MakePlanView(plan *core.ReviewPlanDoc, data *PlanData, viewer *core.MemberDoc) PlanView {
	name := func(id string) string {
		if found := memberIn(data.Members, id); found != nil {
			return memberName(found)
		}
		return "A former member"
	}
	today := core.LocalDateOfInstant(iso(data.Now))
	people := []PlanPersonView{}
	for i := range plan.People {
		p := &plan.People[i]
		found := memberIn(data.Members, p.MemberID)
		var offUntil *string
		if found != nil && plan.Status == core.PlanActive {
			offUntil = offUntilOf(found, data.Calendar, data.Now)
		}
		var standInForName *string
		if p.StandInFor != nil && *p.StandInFor != "" {
			standInForName = ptr(name(*p.StandInFor))
		}
		people = append(people, PlanPersonView{
			MemberID: p.MemberID, Name: name(p.MemberID), Answer: answerOf(plan, p, data), AskedAt: p.AskedAt,
			OffUntil: offUntil, StandInForName: standInForName, StandInUntil: p.StandInUntil,
		})
	}
	var rule *core.ReviewPlan
	if plan.Status == core.PlanActive {
		rule = core.RuleOf(plan, data.Members, today)
	}
	var mine *PlanPersonView
	for i := range people {
		if people[i].MemberID == viewer.ID {
			mine = &people[i]
			break
		}
	}
	waiting := false
	if plan.Status == core.PlanActive && plan.Mode == core.ModeSparring && rule == nil {
		for _, p := range people {
			if p.Answer == AnswerDeclined || p.Answer == AnswerNone {
				waiting = true
			}
		}
	}
	var next *PersonRef
	if waiting {
		skip := []string{}
		for _, p := range plan.People {
			skip = append(skip, p.MemberID)
		}
		for _, c := range PartnerCandidates(data, plan.LeadID, plan.ProjectID, skip) {
			if c.Proposed {
				next = &PersonRef{MemberID: c.MemberID, Name: c.Name}
				break
			}
		}
	}
	var single *core.MergeRequestDoc
	if plan.MergeRequestID != nil {
		for i := range data.Open {
			if data.Open[i].ID == *plan.MergeRequestID {
				single = &data.Open[i]
				break
			}
		}
	}
	label := "One MR"
	switch {
	case plan.JiraKey != nil:
		label = *plan.JiraKey
	case plan.Title != nil:
		label = *plan.Title
	case single != nil:
		label = fmt.Sprintf("!%d", single.GitlabIid)
	}
	scope := "ticket"
	if plan.MergeRequestID != nil {
		scope = "merge_request"
	}
	projectName := ""
	for _, p := range data.Projects {
		if p.ID == plan.ProjectID {
			projectName = p.Name
			break
		}
	}
	removed := []RemovedView{}
	for _, r := range plan.Removed {
		removed = append(removed, RemovedView{Name: name(r.MemberID), At: r.At})
	}
	assignedAs := core.ModeAnyone
	if rule != nil {
		assignedAs = rule.Mode
	}
	openMrs := 0
	if plan.Status == core.PlanActive {
		for i := range data.Open {
			if of := core.PlanOf(&data.Open[i], data.Plans, data.Open); of != nil && of.ID == plan.ID {
				openMrs++
			}
		}
	}
	var myRole *string
	switch {
	case plan.LeadID == viewer.ID:
		myRole = ptr("lead")
	case mine == nil:
	case plan.Mode == core.ModePool:
		myRole = ptr("pool")
	default:
		myRole = ptr("partner")
	}
	var myAnswer *PlanAnswer
	if mine != nil {
		myAnswer = ptr(mine.Answer)
	}
	return PlanView{
		ID: plan.ID, ProjectID: plan.ProjectID, ProjectName: projectName, JiraKey: plan.JiraKey, Title: plan.Title,
		Label: label, Scope: scope, MergeRequestID: plan.MergeRequestID,
		Lead: PersonRef{MemberID: plan.LeadID, Name: name(plan.LeadID)}, Mode: plan.Mode, EveryPartnerReviews: plan.EveryPartnerReviews,
		People: people, Removed: removed, Status: plan.Status, StartedAt: plan.StartedAt, EndedAt: plan.EndedAt,
		AssignedAs: assignedAs, ProposedNext: next, OpenMrs: openMrs, MyRole: myRole, MyAnswer: myAnswer,
		CanEdit: plan.Status == core.PlanActive && mayChange(plan, viewer),
	}
}

// PlansOf is R6: the plans a member leads and those they are asked to spar on or spar on. Pool
// membership is not listed: pool members hear from Balto only when they are picked (UC-22 step 4).
func PlansOf(data *PlanData, viewer *core.MemberDoc) []PlanView {
	chosen := []core.ReviewPlanDoc{}
	for _, p := range data.Plans {
		asked := false
		if p.Mode == core.ModeSparring {
			for _, person := range p.People {
				if person.MemberID == viewer.ID && person.DeclinedAt == nil {
					asked = true
				}
			}
		}
		if p.LeadID == viewer.ID || asked {
			chosen = append(chosen, p)
		}
	}
	sort.SliceStable(chosen, func(i, j int) bool {
		a, b := chosen[i], chosen[j]
		if c := compareText(string(a.Status), string(b.Status)); c != 0 {
			return c < 0
		}
		if c := compareText(b.StartedAt, a.StartedAt); c != 0 {
			return c < 0
		}
		return compareText(a.ID, b.ID) < 0
	})
	out := []PlanView{}
	for i := range chosen {
		out = append(out, MakePlanView(&chosen[i], data, viewer))
	}
	return out
}

// FindPlan is a plan of the viewer's team.
func FindPlan(ctx context.Context, d *Deps, viewer *core.MemberDoc, id string) (*core.ReviewPlanDoc, error) {
	plan, err := store.Get[core.ReviewPlanDoc](ctx, d.Store, core.CReviewPlans, id)
	if err != nil {
		return nil, err
	}
	if plan == nil || plan.TeamID != viewer.TeamID {
		return nil, planNotFound()
	}
	return plan, nil
}

// MergeRequestsOfPlan is R8: the MRs of a plan. The open ones are those the plan applies to now;
// the others carry its key or were attached.
func MergeRequestsOfPlan(ctx context.Context, d *Deps, plan *core.ReviewPlanDoc, data *PlanData) (open, closed []core.MergeRequestDoc, err error) {
	open = []core.MergeRequestDoc{}
	if plan.Status == core.PlanActive {
		for i := range data.Open {
			if of := core.PlanOf(&data.Open[i], data.Plans, data.Open); of != nil && of.ID == plan.ID {
				open = append(open, data.Open[i])
			}
		}
	}
	found := []core.MergeRequestDoc{}
	add := func(mr core.MergeRequestDoc) {
		for i := range found {
			if found[i].ID == mr.ID {
				found[i] = mr
				return
			}
		}
		found = append(found, mr)
	}
	if plan.MergeRequestID != nil {
		one, err := store.Get[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, *plan.MergeRequestID)
		if err != nil {
			return nil, nil, err
		}
		if one != nil && one.TeamID == plan.TeamID {
			add(*one)
		}
	} else {
		if plan.JiraKey != nil {
			byKey, err := store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{
				store.F("teamId", store.Eq, plan.TeamID), store.F("projectId", store.Eq, plan.ProjectID), store.F("jiraKey", store.Eq, *plan.JiraKey)})
			if err != nil {
				return nil, nil, err
			}
			for _, mr := range byKey {
				add(mr)
			}
		}
		attached, err := store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{
			store.F("teamId", store.Eq, plan.TeamID), store.F("reviewPlanId", store.Eq, plan.ID)})
		if err != nil {
			return nil, nil, err
		}
		for _, mr := range attached {
			add(mr)
		}
	}
	closed = []core.MergeRequestDoc{}
	for _, mr := range found {
		if !mr.Open && mr.State != nil {
			closed = append(closed, mr)
		}
	}
	when := func(mr core.MergeRequestDoc) string {
		if mr.MergedAt != nil {
			return *mr.MergedAt
		}
		return mr.GitlabUpdatedAt
	}
	sort.SliceStable(closed, func(i, j int) bool { return compareText(when(closed[j]), when(closed[i])) < 0 })
	return open, closed, nil
}

// CardPlan is what the MR card says about the plan, and whether to ask the lead for a sparring
// partner (UC-05 A9, UC-22 A8).
type CardPlan struct {
	Applied         *core.AppliedPlan
	SuggestSparring bool
}

// PlanOnCard is legacy planOnCard. viewerID "" is no viewer.
func PlanOnCard(mr *core.MergeRequestDoc, data *PlanData, viewerID string) CardPlan {
	applied := core.AppliedPlanOf(mr, data.Plans, data.Open, data.Members, core.LocalDateOfInstant(iso(data.Now)))
	if applied != nil || !mr.Open || viewerID == "" || mr.Accountable == nil || mr.Accountable.MemberID == nil || *mr.Accountable.MemberID != viewerID {
		return CardPlan{Applied: applied}
	}
	// Under Anyone with no plan: a larger MR, or the third open MR of the same ticket.
	hint := agreementValuesOf(data.Agreements).SparringHintLines
	ofTicket := 0
	if mr.JiraKey != nil {
		for _, other := range data.Open {
			if other.ProjectID == mr.ProjectID && other.JiraKey != nil && *other.JiraKey == *mr.JiraKey {
				ofTicket++
			}
		}
	}
	lines := 0
	if mr.ChangedLines != nil {
		lines = *mr.ChangedLines
	}
	return CardPlan{Applied: applied, SuggestSparring: lines > hint || ofTicket >= 3}
}

// ----------------------------------------------------------------------------------- writes

func projectFor(ctx context.Context, d *Deps, actor *core.MemberDoc, projectID string) (*core.ProjectDoc, error) {
	project, err := store.Get[core.ProjectDoc](ctx, d.Store, core.CProjects, projectID)
	if err != nil {
		return nil, err
	}
	if project == nil || project.TeamID != actor.TeamID || project.ArchivedAt != nil {
		return nil, core.Refuse(400, "unknown_project", "This project does not belong to your team.").WithField("projectId")
	}
	return project, nil
}

type peopleContext struct {
	project       *core.ProjectDoc
	leadID        string
	accountableID string // "" for none
	members       []core.MemberDoc
	before        []core.PlanPerson
	beforeMode    core.ReviewMode // "" for none
	now           string
}

// checkedPeople are the people of a plan, checked: UC-22 step 3 (a pool needs two), E4 (not the
// lead, not the accountable human), UC-25 E3 (allocated to the project). People who stay keep their answer.
func checkedPeople(input PlanChange, c peopleContext) ([]core.PlanPerson, error) {
	refuse := func(code, message string) error { return core.Refuse(400, code, message).WithField("people") }
	ids := []string{}
	seen := map[string]bool{}
	for _, p := range input.People {
		ids = append(ids, p.MemberID)
		seen[p.MemberID] = true
	}
	if len(seen) != len(ids) {
		return nil, refuse("person_twice", "A person can be named once.")
	}
	if len(ids) > planMaxPeople {
		return nil, refuse("too_many_people", fmt.Sprintf("A plan names at most %d people.", planMaxPeople))
	}
	if input.Mode == core.ModeAnyone && len(ids) > 0 {
		return nil, refuse("anyone_names_nobody", "Anyone names nobody: each MR goes to the next developer.")
	}
	if input.Mode == core.ModeSparring && len(ids) == 0 {
		return nil, refuse("partner_missing", "Name at least one sparring partner.")
	}
	if input.Mode == core.ModePool && len(ids) < 2 {
		return nil, refuse("pool_too_small", "A pool needs at least two people.")
	}
	if input.EveryPartnerReviews != nil && *input.EveryPartnerReviews && input.Mode != core.ModeSparring {
		return nil, core.Refuse(400, "sparring_only", "Only sparring partners can all review each MR.").WithField("everyPartnerReviews")
	}
	people := []core.PlanPerson{}
	for _, p := range input.People {
		if p.MemberID == c.leadID || (c.accountableID != "" && p.MemberID == c.accountableID) {
			return nil, refuse("lead_cannot_review", "The lead cannot review their own ticket.")
		}
		member := memberIn(c.members, p.MemberID)
		if member == nil || member.Status != core.MemberActive {
			return nil, refuse("unknown_member", "One of the people is not a member of this team.")
		}
		if !containsID(member.ProjectIDs, c.project.ID) {
			return nil, refuse("not_in_project", fmt.Sprintf("%s is not allocated to %s.", memberName(member), c.project.Name))
		}
		standInFor := p.StandInFor
		standInUntil := p.StandInUntil
		if (standInFor == nil) != (standInUntil == nil) {
			return nil, refuse("stand_in_incomplete", "A stand-in needs the partner they cover and the last day.")
		}
		if standInFor != nil && (input.Mode != core.ModeSparring || *standInFor == p.MemberID || !containsID(ids, *standInFor)) {
			return nil, refuse("stand_in_for_unknown", "A stand-in covers a sparring partner of this plan.")
		}
		if standInUntil != nil && !planLocalDate.MatchString(*standInUntil) {
			return nil, refuse("stand_in_until_invalid", "Give the last day of the stand-in as a date.")
		}
		person := core.PlanPerson{MemberID: p.MemberID, AskedAt: c.now, StandInFor: standInFor, StandInUntil: standInUntil}
		if c.beforeMode == input.Mode {
			for _, b := range c.before {
				if b.MemberID == p.MemberID {
					person.AskedAt = b.AskedAt
					person.AcceptedAt = b.AcceptedAt
					person.DeclinedAt = b.DeclinedAt
					break
				}
			}
		}
		people = append(people, person)
	}
	return people, nil
}

func planPeopleIDs(people []core.PlanPerson) []string {
	out := []string{}
	for _, p := range people {
		out = append(out, p.MemberID)
	}
	return out
}

type planKeyDoc struct {
	TeamID string `json:"teamId"`
	PlanID string `json:"planId"`
}

// CreatePlan is UC-22 main flow, A3, A5. The member who makes the plan is its lead. When the
// ticket already has a plan, that plan is returned and nothing changes (E2).
func CreatePlan(ctx context.Context, d *Deps, lead *core.MemberDoc, input PlanInput) (created bool, id string, err error) {
	project, err := projectFor(ctx, d, lead, input.ProjectID)
	if err != nil {
		return false, "", err
	}
	if !containsID(lead.ProjectIDs, project.ID) {
		return false, "", core.Refuse(403, "not_in_project", fmt.Sprintf("You are not allocated to %s.", project.Name))
	}
	members, err := TeamMembers(ctx, d, lead.TeamID)
	if err != nil {
		return false, "", err
	}

	var jiraKey, title *string
	accountableID := ""
	mergeRequestID := input.MergeRequestID
	if mergeRequestID != nil {
		// A3: a plan for one MR only, made by the person accountable for it.
		mr, err := store.Get[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, *mergeRequestID)
		if err != nil {
			return false, "", err
		}
		if mr == nil || mr.TeamID != lead.TeamID || mr.ProjectID != project.ID || !mr.Open {
			return false, "", core.Refuse(400, "unknown_merge_request", "There is no such open MR in this project.").WithField("mergeRequestId")
		}
		if mr.Accountable == nil || mr.Accountable.MemberID == nil || *mr.Accountable.MemberID != lead.ID {
			return false, "", core.Refuse(403, "lead_only", "Only the author of an MR can plan its review.")
		}
		accountableID = lead.ID
	} else {
		if input.JiraKey != nil {
			if k := strings.ToUpper(strings.TrimSpace(*input.JiraKey)); k != "" {
				jiraKey = &k
			}
		}
		if jiraKey == nil && input.Title != nil {
			if t := strings.TrimSpace(*input.Title); t != "" {
				title = &t
			}
		}
		if jiraKey != nil && !core.JiraKey.MatchString(*jiraKey) {
			return false, "", core.Refuse(400, "jira_key_invalid", "Enter the Jira key as in Jira, for example PAY-123.").WithField("jiraKey")
		}
		if jiraKey == nil && title == nil {
			return false, "", core.Refuse(400, "ticket_missing", "Enter the Jira key of the ticket, or a title for work without one.").WithField("jiraKey")
		}
	}

	keyID := core.PlanKeyID(&core.ReviewPlanDoc{ProjectID: project.ID, JiraKey: jiraKey, MergeRequestID: mergeRequestID})
	if keyID != nil {
		existing, err := store.Get[planKeyDoc](ctx, d.Store, core.CReviewPlanKeys, *keyID)
		if err != nil {
			return false, "", err
		}
		if existing != nil {
			return false, existing.PlanID, nil
		}
	}

	// E5: with nobody else in the project there is nobody to name, and the next developer does not exist either.
	someone := false
	for _, m := range members {
		if m.Status == core.MemberActive && m.ID != lead.ID && containsID(m.ProjectIDs, project.ID) {
			someone = true
		}
	}
	if !someone {
		return false, "", core.Refuse(409, "nobody_else_in_project", fmt.Sprintf("Nobody else is allocated to %s. No plan can be made.", project.Name))
	}
	now := d.NowISO()
	people, err := checkedPeople(input.PlanChange, peopleContext{project: project, leadID: lead.ID, accountableID: accountableID, members: members, now: now})
	if err != nil {
		return false, "", err
	}
	id = platform.RandomID()
	plan := core.ReviewPlanDoc{
		TeamID: lead.TeamID, ProjectID: project.ID, JiraKey: jiraKey, Title: title, MergeRequestID: mergeRequestID,
		LeadID: lead.ID, Mode: input.Mode, EveryPartnerReviews: input.EveryPartnerReviews != nil && *input.EveryPartnerReviews,
		People: people, Removed: []core.RemovedPlanPerson{}, Status: core.PlanActive, StartedAt: now,
	}
	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		if keyID != nil {
			if err := tx.Create(ctx, core.CReviewPlanKeys, *keyID, planKeyDoc{TeamID: lead.TeamID, PlanID: id}); err != nil {
				return err
			}
		}
		if err := tx.Create(ctx, core.CReviewPlans, id, plan); err != nil {
			return err
		}
		return AuditInTx(ctx, tx, d, AuditInput{TeamID: lead.TeamID, Target: "plan:" + id, Action: "plan_created", Cause: "member:" + lead.ID,
			Detail: map[string]any{"mode": plan.Mode, "people": planPeopleIDs(people)}})
	})
	if err != nil {
		if !errors.Is(err, store.ErrAlreadyExists) || keyID == nil {
			return false, "", err
		}
		// Two members planned the same ticket in the same moment: the first plan stands.
		first, ferr := store.Get[planKeyDoc](ctx, d.Store, core.CReviewPlanKeys, *keyID)
		if ferr != nil {
			return false, "", ferr
		}
		if first == nil {
			return false, "", err
		}
		return false, first.PlanID, nil
	}
	if err := TouchTeam(ctx, d, lead.TeamID); err != nil {
		return false, "", err
	}
	return true, id, nil
}

func requireChange(plan *core.ReviewPlanDoc, actor *core.MemberDoc, members []core.MemberDoc) error {
	if plan.Status != core.PlanActive {
		return core.Refuse(409, "plan_ended", "This plan has ended. It stays as history.")
	}
	if mayChange(plan, actor) {
		return nil
	}
	lead := "Its lead"
	if m := memberIn(members, plan.LeadID); m != nil {
		lead = m.FirstName
	}
	return core.Refuse(403, "lead_only", fmt.Sprintf("%s leads this plan. Only %s or an admin can change it.", lead, lead))
}

// ChangePlan is UC-22 A6: the lead changes the mode or the people. It applies to MRs not yet under review.
func ChangePlan(ctx context.Context, d *Deps, actor *core.MemberDoc, id string, input PlanChange) error {
	plan, err := FindPlan(ctx, d, actor, id)
	if err != nil {
		return err
	}
	members, err := TeamMembers(ctx, d, actor.TeamID)
	if err != nil {
		return err
	}
	if err := requireChange(plan, actor, members); err != nil {
		return err
	}
	project, err := projectFor(ctx, d, actor, plan.ProjectID)
	if err != nil {
		return err
	}
	// A plan for one MR was made by the person accountable for it (E4).
	accountableID := ""
	if plan.MergeRequestID != nil {
		accountableID = plan.LeadID
	}
	people, err := checkedPeople(input, peopleContext{project: project, leadID: plan.LeadID, accountableID: accountableID, members: members, before: plan.People, beforeMode: plan.Mode, now: d.NowISO()})
	if err != nil {
		return err
	}
	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		if err := tx.Update(ctx, core.CReviewPlans, id, map[string]any{"mode": input.Mode, "everyPartnerReviews": input.EveryPartnerReviews != nil && *input.EveryPartnerReviews, "people": people}); err != nil {
			return err
		}
		return AuditInTx(ctx, tx, d, AuditInput{TeamID: plan.TeamID, Target: "plan:" + id, Action: "plan_changed", Cause: "member:" + actor.ID,
			Detail: map[string]any{"mode": input.Mode, "people": planPeopleIDs(people)}})
	})
	if err != nil {
		return err
	}
	return TouchTeam(ctx, d, plan.TeamID)
}

// AnswerPlan is UC-22 step 4 and A6: a sparring partner accepts or declines; declining after accepting is stepping down.
func AnswerPlan(ctx context.Context, d *Deps, partner *core.MemberDoc, id string, accept bool) error {
	plan, err := FindPlan(ctx, d, partner, id)
	if err != nil {
		return err
	}
	if plan.Status != core.PlanActive {
		return core.Refuse(409, "plan_ended", "This plan has ended. It stays as history.")
	}
	asked := false
	for _, p := range plan.People {
		if p.MemberID == partner.ID {
			asked = true
		}
	}
	if plan.Mode != core.ModeSparring || !asked {
		return core.Refuse(409, "not_asked", "You were not asked to be a sparring partner on this plan.")
	}
	now := d.NowISO()
	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		fresh, err := store.Get[core.ReviewPlanDoc](ctx, tx, core.CReviewPlans, id)
		if err != nil {
			return err
		}
		if fresh == nil {
			return planNotFound()
		}
		people := make([]core.PlanPerson, 0, len(fresh.People))
		for _, p := range fresh.People {
			if p.MemberID == partner.ID {
				if accept {
					if p.AcceptedAt == nil {
						p.AcceptedAt = ptr(now)
					}
					p.DeclinedAt = nil
				} else {
					p.AcceptedAt = nil
					p.DeclinedAt = ptr(now)
				}
			}
			people = append(people, p)
		}
		if err := tx.Update(ctx, core.CReviewPlans, id, map[string]any{"people": people}); err != nil {
			return err
		}
		action := "partner_declined"
		if accept {
			action = "partner_accepted"
		}
		return AuditInTx(ctx, tx, d, AuditInput{TeamID: plan.TeamID, Target: "plan:" + id, Action: action, Cause: "member:" + partner.ID})
	})
	if err != nil {
		return err
	}
	return TouchTeam(ctx, d, plan.TeamID)
}

// EndPlan is UC-22 step 6: the lead ends the plan. It stays as history, and the ticket can be planned again.
func EndPlan(ctx context.Context, d *Deps, actor *core.MemberDoc, id string) error {
	plan, err := FindPlan(ctx, d, actor, id)
	if err != nil {
		return err
	}
	members, err := TeamMembers(ctx, d, actor.TeamID)
	if err != nil {
		return err
	}
	if err := requireChange(plan, actor, members); err != nil {
		return err
	}
	keyID := core.PlanKeyID(plan)
	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		if err := tx.Update(ctx, core.CReviewPlans, id, map[string]any{"status": core.PlanEnded, "endedAt": d.NowISO(), "endedBy": actor.ID}); err != nil {
			return err
		}
		if keyID != nil {
			if err := tx.Delete(ctx, core.CReviewPlanKeys, *keyID); err != nil {
				return err
			}
		}
		return AuditInTx(ctx, tx, d, AuditInput{TeamID: plan.TeamID, Target: "plan:" + id, Action: "plan_ended", Cause: "member:" + actor.ID})
	})
	if err != nil {
		return err
	}
	return TouchTeam(ctx, d, plan.TeamID)
}

// AttachMergeRequest is UC-22 step 5: the lead attaches one of their MRs to the ticket's plan, or takes it out again with nil.
func AttachMergeRequest(ctx context.Context, d *Deps, actor *core.MemberDoc, mergeRequestID string, planID *string) error {
	mr, err := store.Get[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, mergeRequestID)
	if err != nil {
		return err
	}
	if mr == nil || mr.TeamID != actor.TeamID || mr.State == nil {
		return planNotFound()
	}
	members, err := TeamMembers(ctx, d, actor.TeamID)
	if err != nil {
		return err
	}
	var current *core.ReviewPlanDoc
	if mr.ReviewPlanID != nil && *mr.ReviewPlanID != "" {
		if current, err = store.Get[core.ReviewPlanDoc](ctx, d.Store, core.CReviewPlans, *mr.ReviewPlanID); err != nil {
			return err
		}
	}
	if planID == nil {
		if current != nil && current.Status == core.PlanActive {
			if err := requireChange(current, actor, members); err != nil {
				return err
			}
		}
	} else {
		plan, err := FindPlan(ctx, d, actor, *planID)
		if err != nil {
			return err
		}
		if err := requireChange(plan, actor, members); err != nil {
			return err
		}
		if plan.MergeRequestID != nil || plan.ProjectID != mr.ProjectID {
			return core.Refuse(409, "plan_of_another_project", "An MR can be attached to a ticket plan of its own project.")
		}
		if mr.Accountable == nil || mr.Accountable.MemberID == nil || *mr.Accountable.MemberID != plan.LeadID {
			return core.Refuse(409, "not_the_leads_mr", "Only an MR of the plan's lead can be attached.")
		}
	}
	action := "plan_attached"
	var detailPlan *string = planID
	if planID == nil {
		action = "plan_detached"
		detailPlan = mr.ReviewPlanID
	}
	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		if err := tx.Update(ctx, core.CMergeRequests, mergeRequestID, map[string]any{"reviewPlanId": planID}); err != nil {
			return err
		}
		return AuditInTx(ctx, tx, d, AuditInput{TeamID: mr.TeamID, Target: "mr:" + mergeRequestID, Action: action, Cause: "member:" + actor.ID,
			Detail: map[string]any{"planId": detailPlan}})
	})
	if err != nil {
		return err
	}
	return TouchTeam(ctx, d, mr.TeamID)
}

// LeavePlansOutsideProjects is UC-22 E3: a member who is no longer allocated to a project is taken
// out of its plans. With no partner left, or fewer than two people in a pool, MRs are assigned as
// in Anyone until the lead repairs the plan. Returns how many plans changed.
// member needs only its id and team.
func LeavePlansOutsideProjects(ctx context.Context, d *Deps, member *core.MemberDoc, projectIDs []string, cause string) (int, error) {
	memberID, teamID := member.ID, member.TeamID
	plans, err := store.Query[core.ReviewPlanDoc](ctx, d.Store, core.CReviewPlans, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		return 0, err
	}
	now := d.NowISO()
	affected := 0
	for _, plan := range plans {
		in := false
		for _, person := range plan.People {
			if person.MemberID == memberID {
				in = true
			}
		}
		if plan.Status != core.PlanActive || containsID(projectIDs, plan.ProjectID) || !in {
			continue
		}
		affected++
		planID := plan.ID
		err := d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
			fresh, err := store.Get[core.ReviewPlanDoc](ctx, tx, core.CReviewPlans, planID)
			if err != nil || fresh == nil {
				return err
			}
			people := []core.PlanPerson{}
			for _, p := range fresh.People {
				if p.MemberID == memberID {
					continue
				}
				if p.StandInFor != nil && *p.StandInFor == memberID {
					p.StandInFor = nil
					p.StandInUntil = nil
				}
				people = append(people, p)
			}
			removed := append(append([]core.RemovedPlanPerson{}, fresh.Removed...), core.RemovedPlanPerson{MemberID: memberID, At: now})
			if err := tx.Update(ctx, core.CReviewPlans, planID, map[string]any{"people": people, "removed": removed}); err != nil {
				return err
			}
			return AuditInTx(ctx, tx, d, AuditInput{TeamID: plan.TeamID, Target: "plan:" + planID, Action: "person_removed_from_plan", Cause: cause,
				Detail: map[string]any{"memberId": memberID}})
		})
		if err != nil {
			return affected, err
		}
	}
	return affected, nil
}

// --------------------------------------------------------------- general sparring partner

// GeneralPartnerOfView is the partner part of the GeneralPartner schema.
type GeneralPartnerOfView struct {
	MemberID    string  `json:"memberId"`
	Name        string  `json:"name"`
	Answer      string  `json:"answer"`
	AskedAt     string  `json:"askedAt"`
	TicketCount int     `json:"ticketCount"`
	OffUntil    *string `json:"offUntil"`
}

// GeneralPartnerRequest is a member who asked the viewer to be their general sparring partner.
type GeneralPartnerRequest struct {
	MemberID string `json:"memberId"`
	Name     string `json:"name"`
	AskedAt  string `json:"askedAt"`
}

// GeneralPartnerView is the GeneralPartner schema: S4, and the requests of R6 (UC-22 A11).
type GeneralPartnerView struct {
	Partner          *GeneralPartnerOfView `json:"partner"`
	OnlyWithSparring bool                  `json:"onlyWithSparring"`
	// Candidates are whom the member can name: everyone who shares a project with them. Never the member.
	Candidates []PersonRef `json:"candidates"`
	// Requests are members who asked the viewer to be their general sparring partner and wait for the answer.
	Requests []GeneralPartnerRequest `json:"requests"`
}

func sharesProject(a, b *core.MemberDoc) bool {
	for _, id := range a.ProjectIDs {
		if containsID(b.ProjectIDs, id) {
			return true
		}
	}
	return false
}

// MakeGeneralPartnerView is legacy generalPartnerView.
func MakeGeneralPartnerView(data *PlanData, viewer *core.MemberDoc) GeneralPartnerView {
	general := viewer.GeneralPartner
	view := GeneralPartnerView{Candidates: []PersonRef{}, Requests: []GeneralPartnerRequest{}}
	if general != nil {
		partner := memberIn(data.Members, general.MemberID)
		usable := partner != nil && partner.Status == core.MemberActive && sharesProject(partner, viewer)
		var offUntil *string
		if partner != nil && usable {
			offUntil = offUntilOf(partner, data.Calendar, data.Now)
		}
		name := "A former member"
		if partner != nil {
			name = memberName(partner)
		}
		// E3: the partner left the team or shares no project with the member any more.
		answer := "asked"
		switch {
		case !usable:
			answer = "unavailable"
		case general.DeclinedAt != nil:
			answer = "declined"
		case general.AcceptedAt != nil:
			answer = "accepted"
		}
		view.Partner = &GeneralPartnerOfView{MemberID: general.MemberID, Name: name, Answer: answer, AskedAt: general.AskedAt,
			TicketCount: core.TicketCounts(data.Plans)[general.MemberID], OffUntil: offUntil}
		view.OnlyWithSparring = general.OnlyWithSparring
	}
	for i := range data.Members {
		m := &data.Members[i]
		if m.Status == core.MemberActive && m.ID != viewer.ID && sharesProject(m, viewer) {
			view.Candidates = append(view.Candidates, PersonRef{MemberID: m.ID, Name: memberName(m)})
		}
	}
	for i := range data.Members {
		m := &data.Members[i]
		g := m.GeneralPartner
		if m.Status == core.MemberActive && g != nil && g.MemberID == viewer.ID && g.AcceptedAt == nil && g.DeclinedAt == nil {
			view.Requests = append(view.Requests, GeneralPartnerRequest{MemberID: m.ID, Name: memberName(m), AskedAt: g.AskedAt})
		}
	}
	return view
}

// GeneralPartnerInput is the GeneralPartnerInput schema.
type GeneralPartnerInput struct {
	MemberID         *string `json:"memberId"`
	OnlyWithSparring *bool   `json:"onlyWithSparring"`
}

// SetGeneralPartner is UC-22 A11: name, change or remove the general sparring partner, and narrow what it is used for.
func SetGeneralPartner(ctx context.Context, d *Deps, member *core.MemberDoc, input GeneralPartnerInput) error {
	before := member.GeneralPartner
	var next *core.GeneralPartner
	if input.MemberID != nil {
		if *input.MemberID == member.ID {
			return core.Refuse(400, "lead_cannot_review", "You cannot be your own sparring partner.").WithField("memberId")
		}
		partner, err := store.Get[core.MemberDoc](ctx, d.Store, core.CMembers, *input.MemberID)
		if err != nil {
			return err
		}
		if partner == nil || partner.TeamID != member.TeamID || partner.Status != core.MemberActive {
			return core.Refuse(400, "unknown_member", "This person is not a member of your team.").WithField("memberId")
		}
		if !sharesProject(partner, member) {
			return core.Refuse(400, "not_in_project", fmt.Sprintf("%s is not allocated to any of your projects.", memberName(partner))).WithField("memberId")
		}
		var same *core.GeneralPartner
		if before != nil && before.MemberID == *input.MemberID {
			same = before
		}
		next = &core.GeneralPartner{MemberID: *input.MemberID, AskedAt: d.NowISO()}
		if same != nil {
			next.AskedAt = same.AskedAt
			next.AcceptedAt = same.AcceptedAt
			next.DeclinedAt = same.DeclinedAt
			next.OnlyWithSparring = same.OnlyWithSparring
		}
		if input.OnlyWithSparring != nil {
			next.OnlyWithSparring = *input.OnlyWithSparring
		}
	}
	var nextID *string
	if next != nil {
		nextID = &next.MemberID
	}
	err := d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		if err := tx.Update(ctx, core.CMembers, member.ID, map[string]any{"generalPartner": next}); err != nil {
			return err
		}
		return AuditInTx(ctx, tx, d, AuditInput{TeamID: member.TeamID, Target: "member:" + member.ID, Action: "general_partner_set", Cause: "member:" + member.ID,
			Detail: map[string]any{"memberId": nextID}})
	})
	if err != nil {
		return err
	}
	return TouchTeam(ctx, d, member.TeamID)
}

// AnswerGeneralPartner is UC-22 A11: the partner accepts once, or declines.
func AnswerGeneralPartner(ctx context.Context, d *Deps, partner *core.MemberDoc, askedBy string, accept bool) error {
	now := d.NowISO()
	err := d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		asker, err := store.Get[core.MemberDoc](ctx, tx, core.CMembers, askedBy)
		if err != nil {
			return err
		}
		if asker == nil || asker.TeamID != partner.TeamID || asker.GeneralPartner == nil || asker.GeneralPartner.MemberID != partner.ID {
			return core.Refuse(409, "not_asked", "This person did not ask you to be their general sparring partner.")
		}
		general := *asker.GeneralPartner
		if accept {
			if general.AcceptedAt == nil {
				general.AcceptedAt = ptr(now)
			}
			general.DeclinedAt = nil
		} else {
			general.AcceptedAt = nil
			general.DeclinedAt = ptr(now)
		}
		if err := tx.Update(ctx, core.CMembers, askedBy, map[string]any{"generalPartner": general}); err != nil {
			return err
		}
		action := "general_partner_declined"
		if accept {
			action = "general_partner_accepted"
		}
		return AuditInTx(ctx, tx, d, AuditInput{TeamID: partner.TeamID, Target: "member:" + askedBy, Action: action, Cause: "member:" + partner.ID})
	})
	if err != nil {
		return err
	}
	return TouchTeam(ctx, d, partner.TeamID)
}

// ------------------------------------------------------------------- the panel on GitLab's page

// PanelPlan is UC-25 step 1: the review plan as the panel's one line.
type PanelPlan struct {
	Label   *string         `json:"label"`
	Mode    core.ReviewMode `json:"mode"`
	General bool            `json:"general"`
	People  []string        `json:"people"`
}

// PanelPrefilled is what the choice starts with.
type PanelPrefilled struct {
	Mode   core.ReviewMode `json:"mode"`
	People []string        `json:"people"`
}

// PanelCandidate is someone the author can name on the panel.
type PanelCandidate struct {
	Username string     `json:"username"`
	Name     string     `json:"name"`
	Proposed bool       `json:"proposed"`
	AtLimit  bool       `json:"atLimit"`
	Off      *DateRange `json:"off"`
}

// PanelPlanChoice is UC-25 steps 2 and 3: the choice of who reviews.
type PanelPlanChoice struct {
	Scope       string           `json:"scope"`
	JiraKey     *string          `json:"jiraKey"`
	ProjectPath string           `json:"projectPath"`
	Prefilled   PanelPrefilled   `json:"prefilled"`
	Candidates  []PanelCandidate `json:"candidates"`
}

// peopleOfApplied are the people a plan names for an MR today: those of the plan in force, or the general sparring partner.
func peopleOfApplied(applied *core.AppliedPlan, data *PlanData) []*core.MemberDoc {
	var ids []string
	var plan *core.ReviewPlanDoc
	if applied.PlanID != nil {
		for i := range data.Plans {
			if data.Plans[i].ID == *applied.PlanID {
				plan = &data.Plans[i]
				break
			}
		}
	}
	if plan != nil {
		for _, p := range core.PeopleInForce(plan, data.Members, core.LocalDateOfInstant(iso(data.Now))) {
			ids = append(ids, p.MemberID)
		}
	} else {
		ids = applied.Partners
	}
	out := []*core.MemberDoc{}
	for _, id := range ids {
		for i := range data.Members {
			if data.Members[i].ID == id && data.Members[i].Status == core.MemberActive {
				out = append(out, &data.Members[i])
			}
		}
	}
	return out
}

// MakePanelPlan is UC-25 step 1: the review plan as the panel's one line.
func MakePanelPlan(mr *core.MergeRequestDoc, applied *core.AppliedPlan, data *PlanData) *PanelPlan {
	if applied == nil {
		return nil
	}
	var label *string
	if !applied.General {
		if applied.Label != nil {
			label = applied.Label
		} else {
			label = ptr(fmt.Sprintf("!%d", mr.GitlabIid))
		}
	}
	people := []string{}
	for _, m := range peopleOfApplied(applied, data) {
		people = append(people, m.FirstName)
	}
	return &PanelPlan{Label: label, Mode: applied.Mode, General: applied.General, People: people}
}

// MakePanelPlanChoice is UC-25 steps 2 and 3, A1, E4, E6: the choice of who reviews, offered to
// the person accountable for the MR and to nobody else. A ticket without a plan gets a plan of the
// ticket; a ticket with one, and an MR without a Jira key, get a plan for this MR only.
func MakePanelPlanChoice(mr *core.MergeRequestDoc, applied *core.AppliedPlan, data *PlanData, viewer *core.MemberDoc) *PanelPlanChoice {
	var project *core.ProjectDoc
	for i := range data.Projects {
		if data.Projects[i].ID == mr.ProjectID {
			project = &data.Projects[i]
			break
		}
	}
	if !mr.Open || project == nil || mr.Accountable == nil || mr.Accountable.MemberID == nil || *mr.Accountable.MemberID != viewer.ID {
		return nil
	}
	nameable := func(m *core.MemberDoc) bool {
		return m != nil && m.Status == core.MemberActive && containsID(m.ProjectIDs, mr.ProjectID) && m.GitlabUsername != nil && *m.GitlabUsername != ""
	}
	chosen := applied != nil && !applied.General
	general := viewer.GeneralPartner
	var partner *core.MemberDoc
	if general != nil && general.DeclinedAt == nil {
		partner = memberIn(data.Members, general.MemberID)
	}
	prefilled := PanelPrefilled{Mode: core.ModeAnyone, People: []string{}}
	switch {
	case chosen:
		prefilled.Mode = applied.Mode
		for _, m := range peopleOfApplied(applied, data) {
			if nameable(m) {
				prefilled.People = append(prefilled.People, *m.GitlabUsername)
			}
		}
	case nameable(partner):
		prefilled = PanelPrefilled{Mode: core.ModeSparring, People: []string{*partner.GitlabUsername}}
	}
	candidates := []PanelCandidate{}
	for _, c := range PartnerCandidates(data, viewer.ID, mr.ProjectID, nil) {
		member := memberIn(data.Members, c.MemberID)
		if nameable(member) {
			candidates = append(candidates, PanelCandidate{Username: *member.GitlabUsername, Name: c.Name, Proposed: c.Proposed, AtLimit: c.AtLimit, Off: c.Off})
		}
	}
	scope := "ticket"
	if chosen || mr.JiraKey == nil {
		scope = "merge_request"
	}
	return &PanelPlanChoice{Scope: scope, JiraKey: mr.JiraKey, ProjectPath: project.GitlabPath, Prefilled: prefilled, Candidates: candidates}
}
