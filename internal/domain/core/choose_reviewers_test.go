package core

// The reviewer rule tables (C4 section 3): each row of the table, each eligibility condition and
// each step of the next-developer order.

import (
	"math"
	"reflect"
	"testing"

	"balto/internal/domain/timeline"
)

const crNow = "2026-11-23T09:00:00.000Z"

var crRules = AssignmentRules{ResponseTargetMinutes: 240, OpenReviewLimit: 5}

func sp(s string) *string { return &s }
func ip(n int) *int       { return &n }

func crPerson(memberID string) timeline.Person {
	return timeline.Person{MemberID: sp(memberID), GitlabUsername: memberID, Name: memberID}
}

var crMR = AssignableMr{AccountableHuman: ptrTo(crPerson("author")), Reviewers: []timeline.Person{}}

func ptrTo[T any](v T) *T { return &v }

func candidate(member string, over ...func(c *Candidate)) Candidate {
	c := Candidate{
		Member:                          member,
		GitlabUsernameKnown:             true,
		WorkingMinutesBeforeNextTimeOff: math.Inf(1),
		WorkingNow:                      true,
	}
	for _, f := range over {
		f(&c)
	}
	return c
}

type pm struct {
	member   string
	accepted bool
}

func sparring(members []pm, everyPartnerReviews ...bool) *ReviewPlan {
	plan := &ReviewPlan{Mode: ModeSparring, EveryPartnerReviews: len(everyPartnerReviews) > 0 && everyPartnerReviews[0], Members: []PlanMember{}}
	for _, m := range members {
		plan.Members = append(plan.Members, PlanMember{Member: m.member, Accepted: m.accepted})
	}
	return plan
}

func pool(members ...string) *ReviewPlan {
	plan := &ReviewPlan{Mode: ModePool, Members: []PlanMember{}}
	for _, m := range members {
		plan.Members = append(plan.Members, PlanMember{Member: m, Accepted: true})
	}
	return plan
}

func pickWith(candidates []Candidate, plan *ReviewPlan, mr AssignableMr) *Choice {
	return ChooseReviewers(mr, plan, candidates, crRules, crNow)
}

func pick(candidates []Candidate, plan ...*ReviewPlan) *Choice {
	var p *ReviewPlan
	if len(plan) > 0 {
		p = plan[0]
	}
	return pickWith(candidates, p, crMR)
}

func eq(t *testing.T, got, want any) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Errorf("\n got: %#v\nwant: %#v", got, want)
	}
}

// matches is toMatchObject({reviewers, route}).
func matches(t *testing.T, got *Choice, reviewers []string, route ReviewerRoute) {
	t.Helper()
	if got == nil {
		t.Fatalf("got nil, want %v by %s", reviewers, route)
	}
	eq(t, got.Reviewers, reviewers)
	eq(t, got.Route, route)
}

func reviewersOf(c *Choice) []string {
	if c == nil {
		return nil
	}
	return c.Reviewers
}

func TestChooseReviewersTable(t *testing.T) {
	t.Run("UC-05: the table of chooseReviewers, row by row", func(t *testing.T) {
		t.Run("row 1, UC-05 A1: a reviewer the author set in GitLab is kept", func(t *testing.T) {
			mr := crMR
			mr.Reviewers = []timeline.Person{crPerson("ben")}
			matches(t, pickWith([]Candidate{candidate("ana"), candidate("ben")}, nil, mr), []string{"ben"}, RouteChosenByAuthor)
		})

		t.Run("row 2, UC-05 main flow: every available accepted partner reviews when the lead asked for that", func(t *testing.T) {
			result := pick([]Candidate{candidate("ana"), candidate("ben"), candidate("cleo")}, sparring([]pm{{"ana", true}, {"ben", true}, {"cleo", false}}, true))
			matches(t, result, []string{"ana", "ben"}, RouteSparringPartner)
		})

		t.Run("row 3, UC-05 main flow: the available partner with the fewest open reviews on this ticket, then the one assigned longest ago", func(t *testing.T) {
			plan := sparring([]pm{{"ana", true}, {"ben", true}})
			matches(t, pick([]Candidate{
				candidate("ana", func(c *Candidate) { c.OpenReviewsOnThisTicket = 2 }),
				candidate("ben", func(c *Candidate) { c.OpenReviewsOnThisTicket = 1 }),
			}, plan), []string{"ben"}, RouteSparringPartner)
			tied := []Candidate{
				candidate("ana", func(c *Candidate) { c.LastAssignedAt = sp("2026-11-20T10:00:00.000Z") }),
				candidate("ben", func(c *Candidate) { c.LastAssignedAt = sp("2026-11-19T10:00:00.000Z") }),
			}
			eq(t, reviewersOf(pick(tied, plan)), []string{"ben"})
		})

		t.Run("row 3, UC-05 A8: a partner At capacity or at the limit of open reviews still gets the MR", func(t *testing.T) {
			result := pick([]Candidate{candidate("ana", func(c *Candidate) { c.AtCapacity, c.OpenReviews = true, 9 }), candidate("ben")}, sparring([]pm{{"ana", true}}))
			matches(t, result, []string{"ana"}, RouteSparringPartner)
		})

		t.Run("row 3: a partner who is off but back within the response target is available", func(t *testing.T) {
			backInTwoHours := candidate("ana", func(c *Candidate) { c.OffUntil, c.WorkingNow = sp("2026-11-23T11:00:00.000Z"), false })
			matches(t, pick([]Candidate{backInTwoHours, candidate("ben")}, sparring([]pm{{"ana", true}})), []string{"ana"}, RouteSparringPartner)
		})

		t.Run("row 4, UC-05 main flow: the next developer among the pool", func(t *testing.T) {
			result := pick([]Candidate{
				candidate("ana"),
				candidate("ben", func(c *Candidate) { c.AssignedToday = 2 }),
				candidate("cleo", func(c *Candidate) { c.AssignedToday = 1 }),
			}, pool("ben", "cleo"))
			matches(t, result, []string{"cleo"}, RoutePool)
		})

		t.Run("row 5, UC-05 A7: every partner off for longer than the response target gives a stand-in", func(t *testing.T) {
			away := candidate("ana", func(c *Candidate) { c.OffUntil, c.WorkingNow = sp("2026-11-25T08:00:00.000Z"), false })
			matches(t, pick([]Candidate{away, candidate("ben")}, sparring([]pm{{"ana", true}})), []string{"ben"}, RouteStandIn)
		})

		t.Run("row 5, UC-05 A11: nobody in the pool is free gives a stand-in", func(t *testing.T) {
			matches(t, pick([]Candidate{candidate("ana", func(c *Candidate) { c.AtCapacity = true }), candidate("ben")}, pool("ana")), []string{"ben"}, RouteStandIn)
		})

		t.Run("row 5: a partner who has not accepted is not a partner yet", func(t *testing.T) {
			matches(t, pick([]Candidate{candidate("ana"), candidate("ben", func(c *Candidate) { c.AssignedToday = 1 })}, sparring([]pm{{"ben", false}})), []string{"ana"}, RouteStandIn)
		})

		t.Run("row 6, UC-05 main flow: mode Anyone, or no plan, gives the next developer of the project", func(t *testing.T) {
			candidates := []Candidate{candidate("ana", func(c *Candidate) { c.AssignedToday = 1 }), candidate("ben")}
			matches(t, pick(candidates), []string{"ben"}, RouteAnyone)
			matches(t, pick(candidates, &ReviewPlan{Mode: ModeAnyone, Members: []PlanMember{}}), []string{"ben"}, RouteAnyone)
		})

		t.Run("UC-05 E1: nobody eligible gives null", func(t *testing.T) {
			if got := pick([]Candidate{candidate("author"), candidate("ana", func(c *Candidate) { c.AtCapacity = true })}); got != nil {
				t.Errorf("got %+v, want nil", got)
			}
			if got := pick([]Candidate{}); got != nil {
				t.Errorf("got %+v, want nil", got)
			}
		})
	})
}

func TestEligibility(t *testing.T) {
	t.Run("UC-05 step 3: who is eligible as next developer", func(t *testing.T) {
		why := func(over func(c *Candidate), mr ...AssignableMr) Ineligible {
			m := crMR
			if len(mr) > 0 {
				m = mr[0]
			}
			if over == nil {
				return IneligibleBecause(candidate("ana"), m, crRules)
			}
			return IneligibleBecause(candidate("ana", over), m, crRules)
		}

		t.Run("someone free is eligible", func(t *testing.T) { eq(t, why(nil), Ineligible("")) })
		t.Run("UC-05 E4: not with an unknown GitLab username", func(t *testing.T) {
			eq(t, why(func(c *Candidate) { c.GitlabUsernameKnown = false }), IneligibleUsernameUnknown)
		})
		t.Run("UC-05 E3: not when flagged as unable to approve in the project", func(t *testing.T) {
			eq(t, why(func(c *Candidate) { c.FlaggedCannotApprove = true }), IneligibleCannotApprove)
		})
		t.Run("not the author", func(t *testing.T) { eq(t, IneligibleBecause(candidate("author"), crMR, crRules), IneligibleAuthor) })
		t.Run("not the accountable human of an agent-authored MR", func(t *testing.T) {
			eq(t, IneligibleBecause(candidate("sam"), AssignableMr{AccountableHuman: ptrTo(crPerson("sam")), Reviewers: []timeline.Person{}}, crRules), IneligibleAuthor)
		})
		t.Run(`not someone excluded from this MR by a "wrong person" hand-off`, func(t *testing.T) {
			mr := crMR
			mr.Excluded = []string{"ana"}
			eq(t, why(nil, mr), IneligibleExcluded)
		})
		t.Run("not on time off or a non-working day", func(t *testing.T) {
			eq(t, why(func(c *Candidate) { c.OffUntil, c.WorkingNow = sp("2026-11-24T08:00:00.000Z"), false }), IneligibleOff)
		})
		t.Run("UC-05 A10: not with less than the response target of working time before time off", func(t *testing.T) {
			eq(t, why(func(c *Candidate) { c.WorkingMinutesBeforeNextTimeOff = 239 }), IneligibleTimeOffSoon)
			eq(t, why(func(c *Candidate) { c.WorkingMinutesBeforeNextTimeOff = 240 }), Ineligible(""))
		})
		t.Run("not At capacity", func(t *testing.T) { eq(t, why(func(c *Candidate) { c.AtCapacity = true }), IneligibleAtCapacity) })
		t.Run("not at the limit of open reviews", func(t *testing.T) {
			eq(t, why(func(c *Candidate) { c.OpenReviews = 5 }), IneligibleOpenReviewLimit)
			eq(t, why(func(c *Candidate) { c.OpenReviews = 4 }), Ineligible(""))
		})
	})
}

func TestNextDeveloperOrder(t *testing.T) {
	t.Run("UC-05 step 3: the order of the next developer", func(t *testing.T) {
		t.Run("1: fewest reviews assigned today", func(t *testing.T) {
			eq(t, reviewersOf(pick([]Candidate{
				candidate("ana", func(c *Candidate) { c.AssignedToday = 1 }),
				candidate("ben", func(c *Candidate) { c.AssignedToday, c.AssignedLastFiveWorkingDays = 0, 9 }),
			})), []string{"ben"})
		})
		t.Run("2: then fewest in the last five working days", func(t *testing.T) {
			eq(t, reviewersOf(pick([]Candidate{
				candidate("ana", func(c *Candidate) { c.AssignedLastFiveWorkingDays = 4 }),
				candidate("ben", func(c *Candidate) { c.AssignedLastFiveWorkingDays = 3 }),
			})), []string{"ben"})
		})
		t.Run("3: then assigned longest ago, with someone never assigned first", func(t *testing.T) {
			older := candidate("ben", func(c *Candidate) { c.LastAssignedAt = sp("2026-11-10T10:00:00.000Z") })
			newer := candidate("ana", func(c *Candidate) { c.LastAssignedAt = sp("2026-11-12T10:00:00.000Z") })
			eq(t, reviewersOf(pick([]Candidate{newer, older})), []string{"ben"})
			eq(t, reviewersOf(pick([]Candidate{older, candidate("cleo")})), []string{"cleo"})
		})
		t.Run("4: then the lowest member ID", func(t *testing.T) {
			eq(t, reviewersOf(pick([]Candidate{candidate("ben"), candidate("ana")})), []string{"ana"})
		})
		t.Run("UC-05 A4: among those tied on steps 1 and 2, someone working now comes before someone who starts later", func(t *testing.T) {
			later := candidate("ana", func(c *Candidate) { c.WorkingNow = false })
			now := candidate("ben", func(c *Candidate) { c.LastAssignedAt = sp("2026-11-20T10:00:00.000Z") })
			eq(t, reviewersOf(pick([]Candidate{later, now})), []string{"ben"})
			// Working now does not outweigh the load.
			eq(t, reviewersOf(pick([]Candidate{later, candidate("ben", func(c *Candidate) { c.AssignedToday = 1 })})), []string{"ana"})
		})
		t.Run("UC-05 notes: the same situation always gives the same person, whatever the order of the candidates", func(t *testing.T) {
			all := []Candidate{
				candidate("dee", func(c *Candidate) { c.AssignedToday = 1 }),
				candidate("ana", func(c *Candidate) { c.AssignedLastFiveWorkingDays = 2 }),
				candidate("cleo"),
				candidate("ben"),
			}
			expected := pick(all)
			for i := range all {
				rotated := append(append([]Candidate{}, all[i:]...), all[:i]...)
				eq(t, pick(rotated), expected)
				reversed := []Candidate{}
				for j := len(rotated) - 1; j >= 0; j-- {
					reversed = append(reversed, rotated[j])
				}
				eq(t, pick(reversed), expected)
			}
			eq(t, reviewersOf(expected), []string{"ben"})
		})
		t.Run("UC-05 notes: the result explains the pick", func(t *testing.T) {
			got := pick([]Candidate{candidate("ben", func(c *Candidate) { c.AssignedLastFiveWorkingDays = 3 })})
			if got == nil {
				t.Fatal("got nil")
			}
			eq(t, got.Picks, []PickExplanation{{Member: "ben", AssignedToday: 0, AssignedLastFiveWorkingDays: 3}})
		})
	})
}

func TestBackFirst(t *testing.T) {
	t.Run("UC-05 E1: who is back first", func(t *testing.T) {
		t.Run("is the earliest return among those who could review this MR", func(t *testing.T) {
			candidates := []Candidate{
				candidate("ana", func(c *Candidate) { c.OffUntil = sp("2026-11-25T08:00:00.000Z") }),
				candidate("ben", func(c *Candidate) { c.OffUntil = sp("2026-11-24T08:00:00.000Z") }),
				candidate("author", func(c *Candidate) { c.OffUntil = sp("2026-11-23T10:00:00.000Z") }),
				candidate("cleo", func(c *Candidate) { c.OffUntil, c.GitlabUsernameKnown = sp("2026-11-23T10:00:00.000Z"), false }),
			}
			eq(t, BackFirst(candidates, crMR), &BackAt{Member: "ben", At: "2026-11-24T08:00:00.000Z"})
		})
		t.Run("is unknown when nobody is away", func(t *testing.T) {
			eq(t, BackFirst([]Candidate{candidate("ana", func(c *Candidate) { c.AtCapacity = true })}, crMR), (*BackAt)(nil))
		})
	})
}
