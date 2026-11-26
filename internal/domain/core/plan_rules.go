package core

// Which review plan applies to an MR, and what it asks of the reviewer rule (UC-22, UC-05 step 1).
// Pure: it is given the plans, the MRs and the members, and reads nothing else.

import (
	"regexp"
	"slices"
)

// JiraKey is a Jira key as GitLab's own Jira integration reads it: upper case only.
var JiraKey = regexp.MustCompile(`^[A-Z][A-Z0-9_]+-[1-9][0-9]*$`)

// stackDepth is how far "stacked on an MR of the ticket" is followed.
const stackDepth = 5

// PlanKeyID is the document that keeps "one active plan per ticket" and "one plan per MR" true
// (C4, section 5). Nil for a plan of work without a Jira key.
func PlanKeyID(plan *ReviewPlanDoc) *string {
	if plan.MergeRequestID != nil {
		key := "mr:" + *plan.MergeRequestID
		return &key
	}
	if plan.JiraKey == nil {
		return nil
	}
	key := plan.ProjectID + ":" + *plan.JiraKey
	return &key
}

// TicketPlanOf is UC-22 step 5: the ticket's plan an MR belongs to. It was attached by the lead,
// or carries the Jira key, or is stacked on an open MR of the ticket. Depth is 0 for a first call.
func TicketPlanOf(mr *MergeRequestDoc, plans []ReviewPlanDoc, open []MergeRequestDoc, depth int) *ReviewPlanDoc {
	inProject := []*ReviewPlanDoc{}
	for i := range plans {
		p := &plans[i]
		if p.Status == PlanActive && p.MergeRequestID == nil && p.ProjectID == mr.ProjectID {
			inProject = append(inProject, p)
		}
	}
	if mr.ReviewPlanID != nil {
		for _, p := range inProject {
			if p.ID == *mr.ReviewPlanID {
				return p
			}
		}
	}
	if mr.JiraKey != nil {
		for _, p := range inProject {
			if p.JiraKey != nil && *p.JiraKey == *mr.JiraKey {
				return p
			}
		}
	}
	if depth >= stackDepth || mr.TargetBranch == nil || *mr.TargetBranch == "" {
		return nil
	}
	for i := range open {
		other := &open[i]
		if other.ID != mr.ID && other.ProjectID == mr.ProjectID && other.SourceBranch != nil && *other.SourceBranch == *mr.TargetBranch {
			return TicketPlanOf(other, plans, open, depth+1)
		}
	}
	return nil
}

// PlanOf is UC-05 step 1: the plan for this MR, otherwise the plan of its ticket.
func PlanOf(mr *MergeRequestDoc, plans []ReviewPlanDoc, open []MergeRequestDoc) *ReviewPlanDoc {
	for i := range plans {
		p := &plans[i]
		if p.Status == PlanActive && p.MergeRequestID != nil && *p.MergeRequestID == mr.ID {
			return p
		}
	}
	return TicketPlanOf(mr, plans, open, 0)
}

func isAccepted(acceptedAt, declinedAt *string) bool {
	return acceptedAt != nil && declinedAt == nil
}

// PeopleInForce is the people of a plan who can review in its project today: still allocated,
// and a stand-in only during their period.
func PeopleInForce(plan *ReviewPlanDoc, members []MemberDoc, today string) []PlanPerson {
	allocated := map[string]bool{}
	for _, m := range members {
		if m.Status == MemberActive && slices.Contains(m.ProjectIDs, plan.ProjectID) {
			allocated[m.ID] = true
		}
	}
	out := []PlanPerson{}
	for _, p := range plan.People {
		if allocated[p.MemberID] && !(p.StandInUntil != nil && *p.StandInUntil != "" && *p.StandInUntil < today) {
			out = append(out, p)
		}
	}
	return out
}

// RuleOf is what the plan asks of ChooseReviewers. Nil when the plan cannot be followed yet and MRs
// are assigned as in Anyone: no partner has accepted (UC-22 A2), or fewer than two people are left
// in the pool (E3).
func RuleOf(plan *ReviewPlanDoc, members []MemberDoc, today string) *ReviewPlan {
	if plan.Mode == ModeAnyone {
		return &ReviewPlan{Mode: ModeAnyone, EveryPartnerReviews: false, Members: []PlanMember{}}
	}
	people := PeopleInForce(plan, members, today)
	if plan.Mode == ModePool {
		if len(people) < 2 {
			return nil
		}
		rule := &ReviewPlan{Mode: ModePool, EveryPartnerReviews: false, Members: []PlanMember{}}
		for _, p := range people {
			rule.Members = append(rule.Members, PlanMember{Member: p.MemberID, Accepted: true})
		}
		return rule
	}
	anyAccepted := false
	for _, p := range people {
		if isAccepted(p.AcceptedAt, p.DeclinedAt) {
			anyAccepted = true
		}
	}
	if !anyAccepted {
		return nil
	}
	rule := &ReviewPlan{Mode: ModeSparring, EveryPartnerReviews: plan.EveryPartnerReviews, Members: []PlanMember{}}
	for _, p := range people {
		rule.Members = append(rule.Members, PlanMember{Member: p.MemberID, Accepted: isAccepted(p.AcceptedAt, p.DeclinedAt)})
	}
	return rule
}

// AppliedPlan is the plan that decides who reviews an MR, as the assignment and the MR card need it.
type AppliedPlan struct {
	// PlanID is nil for a general sparring partner: that is no plan of its own.
	PlanID  *string `json:"planId"`
	General bool    `json:"general"`
	// Label is the Jira key, or the title of work without one. Nil for a plan of one MR and for a general partner.
	Label  *string     `json:"label"`
	LeadID string      `json:"leadId"`
	Mode   ReviewMode  `json:"mode"`
	Rule   *ReviewPlan `json:"rule"`
	// Partners are the accepted sparring partners, for "Standing in for Ana".
	Partners []string `json:"partners"`
}

// AppliedPlanOf is UC-05 step 1: the plan for this MR, otherwise the plan of its ticket, otherwise
// the lead's general sparring partner (UC-22 A11). Nil with none of these: the mode is Anyone.
// (Legacy appliedPlan; renamed because AppliedPlan is the type.)
func AppliedPlanOf(mr *MergeRequestDoc, plans []ReviewPlanDoc, open []MergeRequestDoc, members []MemberDoc, today string) *AppliedPlan {
	if plan := PlanOf(mr, plans, open); plan != nil {
		rule := RuleOf(plan, members, today)
		partners := []string{}
		if rule != nil && rule.Mode == ModeSparring {
			for _, m := range rule.Members {
				if m.Accepted {
					partners = append(partners, m.Member)
				}
			}
		}
		id := plan.ID
		label := plan.JiraKey
		if label == nil {
			label = plan.Title
		}
		return &AppliedPlan{PlanID: &id, General: false, Label: label, LeadID: plan.LeadID, Mode: plan.Mode, Rule: rule, Partners: partners}
	}
	if mr.Accountable == nil || mr.Accountable.MemberID == nil {
		return nil
	}
	var lead *MemberDoc
	for i := range members {
		if members[i].ID == *mr.Accountable.MemberID {
			lead = &members[i]
			break
		}
	}
	if lead == nil || lead.GeneralPartner == nil {
		return nil
	}
	general := lead.GeneralPartner
	if !isAccepted(general.AcceptedAt, general.DeclinedAt) || general.OnlyWithSparring {
		return nil
	}
	// A partner who is not allocated to the MR's project cannot review there (UC-22 E3).
	var partner *MemberDoc
	for i := range members {
		if members[i].ID == general.MemberID {
			partner = &members[i]
			break
		}
	}
	if partner == nil || partner.Status != MemberActive || !slices.Contains(partner.ProjectIDs, mr.ProjectID) {
		return nil
	}
	rule := &ReviewPlan{Mode: ModeSparring, EveryPartnerReviews: false, Members: []PlanMember{{Member: partner.ID, Accepted: true}}}
	return &AppliedPlan{PlanID: nil, General: true, Label: nil, LeadID: lead.ID, Mode: ModeSparring, Rule: rule, Partners: []string{partner.ID}}
}

// TicketCounts is UC-22 E1: on how many tickets each member is an accepted sparring partner right now.
func TicketCounts(plans []ReviewPlanDoc) map[string]int {
	counts := map[string]int{}
	for _, plan := range plans {
		if plan.Status != PlanActive || plan.Mode != ModeSparring || plan.MergeRequestID != nil {
			continue
		}
		for _, person := range plan.People {
			if isAccepted(person.AcceptedAt, person.DeclinedAt) {
				counts[person.MemberID]++
			}
		}
	}
	return counts
}
