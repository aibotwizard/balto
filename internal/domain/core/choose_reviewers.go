package core

// The rule that names the reviewer (C4 section 3, UC-05). Pure: it is given the MR, the review
// plan and the candidates with their calendar and load, and reads nothing else. It is not a
// recommender and nothing in it is random (decision D15): the same input gives the same person.

import (
	"sort"

	"balto/internal/domain/clock"
	"balto/internal/domain/timeline"
)

// MemberId is a member's ID.
type MemberId = string

// ReviewerRoute is how the reviewer of an MR was chosen. Stored on the assignment and shown on the MR card.
type ReviewerRoute string

const (
	RouteChosenByAuthor  ReviewerRoute = "chosen_by_author"
	RouteSparringPartner ReviewerRoute = "sparring_partner"
	RoutePool            ReviewerRoute = "pool"
	RouteAnyone          ReviewerRoute = "anyone"
	RouteStandIn         ReviewerRoute = "stand_in"
)

// ReviewMode is the mode of a review plan.
type ReviewMode string

const (
	ModeSparring ReviewMode = "sparring"
	ModePool     ReviewMode = "pool"
	ModeAnyone   ReviewMode = "anyone"
)

// PlanMember is a person of a plan as the rule needs them.
type PlanMember struct {
	Member   MemberId `json:"member"`
	Accepted bool     `json:"accepted"`
}

// ReviewPlan is the lead's choice of who reviews (UC-22), as far as this rule needs it.
type ReviewPlan struct {
	Mode                ReviewMode   `json:"mode"`
	EveryPartnerReviews bool         `json:"everyPartnerReviews"`
	Members             []PlanMember `json:"members"`
}

// Candidate is a member allocated to the MR's project, with their calendar and load at the moment of the pick.
type Candidate struct {
	Member              MemberId
	GitlabUsernameKnown bool
	// FlaggedCannotApprove: said so with a "wrong person" hand-off in this project.
	FlaggedCannotApprove    bool
	AtCapacity              bool
	OpenReviews             int
	OpenReviewsOnThisTicket int
	// AssignedToday is the reviews assigned in the member's current working day. Assigned, not finished.
	AssignedToday               int
	AssignedLastFiveWorkingDays int
	LastAssignedAt              *clock.Instant
	// WorkingMinutesBeforeNextTimeOff is from the working clock. +Inf when no time off is planned.
	WorkingMinutesBeforeNextTimeOff float64
	// OffUntil is set while on time off or a non-working day: when they are back.
	OffUntil *clock.Instant
	// WorkingNow: inside their working hours at this moment (UC-05 A4).
	WorkingNow bool
}

// AssignableMr is what the rule needs of the MR.
type AssignableMr struct {
	AccountableHuman *timeline.Person
	// Reviewers are the individual reviewers GitLab already shows.
	Reviewers []timeline.Person
	// Excluded are members excluded from this MR: by a "wrong person" hand-off, or as its first
	// reviewers when a second is picked.
	Excluded []MemberId
}

// AssignmentRules are the values of the working agreement the rule reads.
type AssignmentRules struct {
	ResponseTargetMinutes int
	OpenReviewLimit       int
}

// Ineligible is why a candidate cannot be the next developer. Empty: eligible.
type Ineligible string

const (
	IneligibleUsernameUnknown Ineligible = "username_unknown"
	IneligibleCannotApprove   Ineligible = "cannot_approve"
	IneligibleAuthor          Ineligible = "author"
	IneligibleExcluded        Ineligible = "excluded"
	IneligibleOff             Ineligible = "off"
	IneligibleTimeOffSoon     Ineligible = "time_off_soon"
	IneligibleAtCapacity      Ineligible = "at_capacity"
	IneligibleOpenReviewLimit Ineligible = "open_review_limit"
)

// PickExplanation is the load the pick was made on, so the MR card can explain it: "Ben: 0 reviews today, 3 this week".
type PickExplanation struct {
	Member                      MemberId `json:"member"`
	AssignedToday               int      `json:"assignedToday"`
	AssignedLastFiveWorkingDays int      `json:"assignedLastFiveWorkingDays"`
}

// Choice is who reviews, and how they were chosen.
type Choice struct {
	Reviewers []MemberId        `json:"reviewers"`
	Route     ReviewerRoute     `json:"route"`
	Picks     []PickExplanation `json:"picks"`
}

// BackAt is who is back first, and when (UC-05 E1).
type BackAt struct {
	Member MemberId      `json:"member"`
	At     clock.Instant `json:"at"`
}

func compareText(a, b string) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	}
	return 0
}

func parseMs(instant string) (int64, bool) { return clock.ParseInstantMs(instant) }

// compareLastAssigned: someone never assigned comes first, then whoever was assigned longest ago.
func compareLastAssigned(a, b Candidate) int {
	if a.LastAssignedAt == nil && b.LastAssignedAt == nil {
		return 0
	}
	if a.LastAssignedAt != nil && b.LastAssignedAt != nil && *a.LastAssignedAt == *b.LastAssignedAt {
		return 0
	}
	if a.LastAssignedAt == nil {
		return -1
	}
	if b.LastAssignedAt == nil {
		return 1
	}
	am, aok := parseMs(*a.LastAssignedAt)
	bm, bok := parseMs(*b.LastAssignedAt)
	if !aok || !bok { // NaN in the legacy code: no order
		return 0
	}
	switch {
	case am < bm:
		return -1
	case am > bm:
		return 1
	}
	return 0
}

func containsString(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// barred: conditions that hold whatever the moment: the person could never review this MR as it stands.
func barred(c Candidate, mr AssignableMr) Ineligible {
	if !c.GitlabUsernameKnown {
		return IneligibleUsernameUnknown
	}
	if c.FlaggedCannotApprove {
		return IneligibleCannotApprove
	}
	if mr.AccountableHuman != nil && mr.AccountableHuman.MemberID != nil && *mr.AccountableHuman.MemberID == c.Member {
		return IneligibleAuthor
	}
	if containsString(mr.Excluded, c.Member) {
		return IneligibleExcluded
	}
	return ""
}

// IneligibleBecause is why a candidate cannot be the next developer, or "" when they can (UC-05 step 3).
func IneligibleBecause(c Candidate, mr AssignableMr, rules AssignmentRules) Ineligible {
	if never := barred(c, mr); never != "" {
		return never
	}
	if c.OffUntil != nil {
		return IneligibleOff
	}
	if c.WorkingMinutesBeforeNextTimeOff < float64(rules.ResponseTargetMinutes) {
		return IneligibleTimeOffSoon
	}
	if c.AtCapacity {
		return IneligibleAtCapacity
	}
	if c.OpenReviews >= rules.OpenReviewLimit {
		return IneligibleOpenReviewLimit
	}
	return ""
}

func boolNumber(b bool) int {
	if b {
		return 1
	}
	return 0
}

// NextDeveloper is the eligible candidate with the fewest reviews assigned today, then in the
// last five working days, then someone working right now (UC-05 A4), then the one assigned
// longest ago, then the lowest member ID. Nil with nobody eligible.
func NextDeveloper(candidates []Candidate, mr AssignableMr, rules AssignmentRules) *Candidate {
	eligible := []Candidate{}
	for _, c := range candidates {
		if IneligibleBecause(c, mr, rules) == "" {
			eligible = append(eligible, c)
		}
	}
	sort.SliceStable(eligible, func(i, j int) bool {
		a, b := eligible[i], eligible[j]
		if a.AssignedToday != b.AssignedToday {
			return a.AssignedToday < b.AssignedToday
		}
		if a.AssignedLastFiveWorkingDays != b.AssignedLastFiveWorkingDays {
			return a.AssignedLastFiveWorkingDays < b.AssignedLastFiveWorkingDays
		}
		if d := boolNumber(b.WorkingNow) - boolNumber(a.WorkingNow); d != 0 {
			return d < 0
		}
		if c := compareLastAssigned(a, b); c != 0 {
			return c < 0
		}
		return compareText(a.Member, b.Member) < 0
	})
	if len(eligible) == 0 {
		return nil
	}
	return &eligible[0]
}

func explain(c Candidate) PickExplanation {
	return PickExplanation{Member: c.Member, AssignedToday: c.AssignedToday, AssignedLastFiveWorkingDays: c.AssignedLastFiveWorkingDays}
}

func chosen(route ReviewerRoute, people []Candidate) *Choice {
	choice := &Choice{Reviewers: []MemberId{}, Route: route, Picks: []PickExplanation{}}
	for _, c := range people {
		choice.Reviewers = append(choice.Reviewers, c.Member)
		choice.Picks = append(choice.Picks, explain(c))
	}
	return choice
}

// ChooseReviewers checks the six conditions of the C4 table in order. The first that matches decides.
// Nil: nobody is eligible, and the MR stays in "Needs reviewer" (UC-05 E1).
func ChooseReviewers(mr AssignableMr, plan *ReviewPlan, candidates []Candidate, agreement AssignmentRules, now clock.Instant) *Choice {
	// 1. The author already set an individual reviewer in GitLab.
	if len(mr.Reviewers) > 0 {
		members := []MemberId{}
		for _, p := range mr.Reviewers {
			if p.MemberID != nil {
				members = append(members, *p.MemberID)
			}
		}
		known := map[string]Candidate{}
		for _, c := range candidates {
			known[c.Member] = c // the last of one member wins, as a Map built from a list
		}
		picks := []PickExplanation{}
		for _, m := range members {
			if c, ok := known[m]; ok {
				picks = append(picks, explain(c))
			}
		}
		return &Choice{Reviewers: members, Route: RouteChosenByAuthor, Picks: picks}
	}

	if plan != nil && plan.Mode == ModeSparring {
		// Available: working, or back within the response target. At capacity and the limit of open
		// reviews do not apply to a sparring partner (UC-05 A8).
		accepted := map[string]bool{}
		for _, m := range plan.Members {
			if m.Accepted {
				accepted[m.Member] = true
			}
		}
		nowMs, _ := parseMs(now)
		backBy := nowMs + int64(agreement.ResponseTargetMinutes)*60_000
		available := []Candidate{}
		for _, c := range candidates {
			if !accepted[c.Member] || barred(c, mr) != "" {
				continue
			}
			if c.OffUntil != nil {
				off, ok := parseMs(*c.OffUntil)
				if !ok || off > backBy {
					continue
				}
			}
			available = append(available, c)
		}
		sort.SliceStable(available, func(i, j int) bool {
			a, b := available[i], available[j]
			if a.OpenReviewsOnThisTicket != b.OpenReviewsOnThisTicket {
				return a.OpenReviewsOnThisTicket < b.OpenReviewsOnThisTicket
			}
			if c := compareLastAssigned(a, b); c != 0 {
				return c < 0
			}
			return compareText(a.Member, b.Member) < 0
		})
		// 2. Every partner reviews.
		if plan.EveryPartnerReviews && len(available) > 0 {
			everyone := append([]Candidate{}, available...)
			sort.SliceStable(everyone, func(i, j int) bool { return compareText(everyone[i].Member, everyone[j].Member) < 0 })
			return chosen(RouteSparringPartner, everyone)
		}
		// 3. One partner: the fewest open reviews on this ticket, then the one assigned longest ago.
		if len(available) > 0 {
			return chosen(RouteSparringPartner, available[:1])
		}
	}

	if plan != nil && plan.Mode == ModePool {
		// 4. The next developer among the pool.
		inPool := map[string]bool{}
		for _, m := range plan.Members {
			inPool[m.Member] = true
		}
		pooled := []Candidate{}
		for _, c := range candidates {
			if inPool[c.Member] {
				pooled = append(pooled, c)
			}
		}
		if next := NextDeveloper(pooled, mr, agreement); next != nil {
			return chosen(RoutePool, []Candidate{*next})
		}
	}

	// 5. Sparring or Pool found nobody: a stand-in. 6. Anyone, or no plan.
	next := NextDeveloper(candidates, mr, agreement)
	if next == nil {
		return nil
	}
	if plan != nil && (plan.Mode == ModeSparring || plan.Mode == ModePool) {
		return chosen(RouteStandIn, []Candidate{*next})
	}
	return chosen(RouteAnyone, []Candidate{*next})
}

// BackFirst is UC-05 E1: who is back first, among those who could review this MR once they are
// back. Nil when nobody is away: then nothing says when someone becomes free.
func BackFirst(candidates []Candidate, mr AssignableMr) *BackAt {
	type away struct {
		c  Candidate
		ms int64
	}
	list := []away{}
	for _, c := range candidates {
		if barred(c, mr) != "" || c.OffUntil == nil {
			continue
		}
		if ms, ok := parseMs(*c.OffUntil); ok {
			list = append(list, away{c, ms})
		}
	}
	sort.SliceStable(list, func(i, j int) bool {
		if list[i].ms != list[j].ms {
			return list[i].ms < list[j].ms
		}
		return compareText(list[i].c.Member, list[j].c.Member) < 0
	})
	if len(list) == 0 {
		return nil
	}
	return &BackAt{Member: list[0].c.Member, At: *list[0].c.OffUntil}
}
