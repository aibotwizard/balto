package timeline

import (
	"reflect"
	"sort"
	"strconv"
	"strings"
	"testing"

	"balto/internal/domain/clock"
)

// 2026-11-23 is a Monday. Clocks run in Bern time, at UTC+1 in November. Unless a test says
// otherwise everybody works 10:00–18:00 in Bern, which is 09:00–17:00 UTC, so the UTC times
// below read as the working day.
const day = "2026-11-23"

func at(hhmm string, date ...string) string {
	d := day
	if len(date) > 0 {
		d = date[0]
	}
	return d + "T" + hhmm + ":00.000Z"
}

func user(username string, isBot ...bool) GitLabUserRef {
	return GitLabUserRef{Username: username, Name: strings.ToUpper(username[:1]) + username[1:], IsBot: len(isBot) > 0 && isBot[0]}
}

var (
	ana   = user("ana")
	rok   = user("rok")
	iva   = user("iva")
	agent = user("agent-bot", true)
)

var members = []ReplayMember{
	{ID: "m-ana", GitlabUsername: sp("ana")},
	{ID: "m-rok", GitlabUsername: sp("rok")},
	{ID: "m-iva", GitlabUsername: sp("iva")},
	{ID: "m-new", GitlabUsername: nil},
}

func person(u GitLabUserRef) Person {
	var id *string
	for _, m := range members {
		if m.GitlabUsername != nil && *m.GitlabUsername == u.Username {
			id = sp(m.ID)
		}
	}
	return Person{MemberID: id, GitlabUsername: u.Username, Name: u.Name}
}

func weekdays(from, to string) clock.WorkingPattern {
	h := clock.DayHours{From: from, To: to}
	return clock.WorkingPattern{clock.Mon: h, clock.Tue: h, clock.Wed: h, clock.Thu: h, clock.Fri: h}
}

var utcHours = clock.WorkingHours{Pattern: weekdays("10:00", "18:00"), TimeOff: []clock.TimeRange{}, TeamHolidays: []string{}, ReviewWindows: []string{}}

func hours(string) clock.WorkingHours { return utcHours }

type actT struct {
	kind  ActivityKind
	actor GitLabUserRef
	at    string
}

func acts(list []actT) []ActivityEntry {
	out := []ActivityEntry{}
	for _, a := range list {
		out = append(out, ActivityEntry{Kind: a.kind, Actor: a.actor, At: a.at})
	}
	return out
}

type rv struct {
	u     GitLabUserRef
	state ReviewState
}

func reviewers(list ...rv) []ObservedReviewer {
	out := []ObservedReviewer{}
	for _, r := range list {
		out = append(out, ObservedReviewer{User: r.u, State: r.state})
	}
	return out
}

type om func(o *MrObservation)

func withActivity(a []ActivityEntry) om       { return func(o *MrObservation) { o.Activity = a } }
func withReviewers(r []ObservedReviewer) om   { return func(o *MrObservation) { o.Reviewers = r } }
func approvedBy(users ...GitLabUserRef) om    { return func(o *MrObservation) { o.ApprovedBy = users } }
func required(n *int) om                      { return func(o *MrObservation) { o.ApprovalsStillRequired = n } }
func withState(s MrStatus) om                 { return func(o *MrObservation) { o.State = s } }
func withDraft(b bool) om                     { return func(o *MrObservation) { o.Draft = b } }
func withPipeline(p Pipeline) om              { return func(o *MrObservation) { o.Pipeline = p } }
func updated(t string) om                     { return func(o *MrObservation) { o.GitlabUpdatedAt = t } }
func withAuthor(u GitLabUserRef) om           { return func(o *MrObservation) { o.Author = u } }
func withAssignees(us ...GitLabUserRef) om    { return func(o *MrObservation) { o.Assignees = us } }
func withTitle(s string) om                   { return func(o *MrObservation) { o.Title = s } }
func withFindings(f *AiFindings) om           { return func(o *MrObservation) { o.AiFindings = f } }
func withEvidence(b bool) om                  { return func(o *MrObservation) { o.HasEvidenceBlock = b } }
func approvedAll(users ...GitLabUserRef) []om { return []om{approvedBy(users...), required(ip(0))} }
func join(groups ...[]om) []om {
	out := []om{}
	for _, g := range groups {
		out = append(out, g...)
	}
	return out
}

func obs(over ...om) MrObservation {
	o := MrObservation{
		GitlabURL:              "https://gitlab.example.test",
		ProjectPath:            "team/shop",
		Iid:                    12,
		WebURL:                 "https://gitlab.example.test/team/shop/-/merge_requests/12",
		Title:                  "Add basket totals",
		State:                  StatusOpened,
		Author:                 ana,
		Assignees:              []GitLabUserRef{},
		Reviewers:              []ObservedReviewer{},
		ApprovedBy:             []GitLabUserRef{},
		ApprovalsStillRequired: ip(1),
		Pipeline:               PipelineSuccess,
		Labels:                 []string{},
		SourceBranch:           "basket-totals",
		TargetBranch:           "main",
		ChangedLines:           ip(40),
		JiraKeys:               []string{},
		Activity:               []ActivityEntry{},
		GitlabUpdatedAt:        at("09:00"),
		Trigger:                TriggerPageOpen,
		ReaderVersion:          "1",
	}
	for _, f := range over {
		f(&o)
	}
	return o
}

// seen is an observation event. gitlabUpdatedAt defaults to the newest activity time.
func seen(id, receivedAt string, over ...om) TimelineEvent {
	probe := obs(over...)
	newest := ""
	times := []string{}
	for _, a := range probe.Activity {
		times = append(times, a.At)
	}
	sort.Strings(times)
	if len(times) > 0 {
		newest = times[len(times)-1]
	} else {
		newest = receivedAt
	}
	o := obs(append([]om{updated(newest)}, over...)...)
	return TimelineEvent{ID: id, Kind: EventObservation, ReceivedAt: receivedAt, ReportedBy: "m-ana", Observation: &o}
}

func act(id, atTime string, action BaltoAction, actor ...string) TimelineEvent {
	who := "m-ana"
	if len(actor) > 0 {
		who = actor[0]
	}
	a := action
	return TimelineEvent{ID: id, Kind: EventAction, At: atTime, Actor: who, Action: &a}
}

func replay(events []TimelineEvent, over ...func(in *ReplayInput)) ReplayResult {
	in := ReplayInput{Events: events, Members: members, Hours: hours, Now: at("17:00")}
	for _, f := range over {
		f(&in)
	}
	return BuildTimeline(in)
}

// shape writes intervals as short text: "state holder start–end rN".
func shape(result ReplayResult) []string {
	out := []string{}
	for _, i := range result.Intervals {
		holder := string(i.Holder.Kind)
		switch i.Holder.Kind {
		case HolderAuthor:
			holder = i.Holder.Person.GitlabUsername
		case HolderReviewers:
			names := []string{}
			for _, p := range i.Holder.People {
				names = append(names, p.GitlabUsername)
			}
			holder = strings.Join(names, "+")
		}
		hm := func(at *string) string {
			if at == nil {
				return "…"
			}
			return (*at)[11:16]
		}
		start := i.StartedAt
		out = append(out, string(i.State)+" "+holder+" "+hm(&start)+"–"+hm(i.EndedAt)+" r"+itoa(i.Round))
	}
	return out
}

func itoa(n int) string { return strconv.Itoa(n) }

func eq(t *testing.T, got, want any) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Errorf("\n got: %#v\nwant: %#v", got, want)
	}
}

func last[T any](list []T, n int) []T {
	if len(list) < n {
		return list
	}
	return list[len(list)-n:]
}

// One history, used by several tests.
var history = []actT{
	{ActivityMarkedReady, ana, at("09:00")},
	{ActivityReviewRequested, ana, at("09:10")},
	{ActivityChangesRequested, rok, at("10:00")},
	{ActivityPushed, ana, at("10:30")},
	{ActivityReviewRequested, ana, at("10:40")},
	{ActivityApproved, rok, at("11:00")},
	{ActivityPushed, ana, at("11:30")}, // the project resets approvals on a push
	{ActivityApproved, rok, at("12:00")},
	{ActivityMerged, ana, at("12:30")},
}

func upTo(n int) []ActivityEntry { return acts(history[:n]) }

func historyPlus(n int, more ...actT) []actT {
	return append(append([]actT{}, history[:n]...), more...)
}

// promptEvents is the history seen a minute after each step.
func promptEvents() []TimelineEvent {
	return []TimelineEvent{
		seen("p1", at("09:01"), withActivity(upTo(1))),
		seen("p2", at("09:11"), withActivity(upTo(2)), withReviewers(reviewers(rv{rok, ReviewUnreviewed}))),
		seen("p3", at("10:01"), withActivity(upTo(3)), withReviewers(reviewers(rv{rok, ReviewRequestedChanges}))),
		seen("p4", at("10:31"), withActivity(upTo(4)), withReviewers(reviewers(rv{rok, ReviewRequestedChanges}))),
		seen("p5", at("10:41"), withActivity(upTo(5)), withReviewers(reviewers(rv{rok, ReviewUnreviewed}))),
		seen("p6", at("11:01"), join([]om{withActivity(upTo(6)), withReviewers(reviewers(rv{rok, ReviewApproved}))}, approvedAll(rok))...),
		seen("p7", at("11:31"), withActivity(upTo(7)), withReviewers(reviewers(rv{rok, ReviewUnreviewed}))),
		seen("p8", at("12:01"), join([]om{withActivity(upTo(8)), withReviewers(reviewers(rv{rok, ReviewApproved}))}, approvedAll(rok))...),
		seen("p9", at("12:31"), join([]om{withActivity(upTo(9)), withState(StatusMerged), withReviewers(reviewers(rv{rok, ReviewApproved}))}, approvedAll(rok))...),
	}
}

var expectedShape = []string{
	"needs_reviewer nobody 09:00–09:10 r1",
	"waiting_for_review rok 09:10–10:00 r1",
	"with_author ana 10:00–10:40 r1",
	"waiting_for_review rok 10:40–11:00 r2",
	"ready_to_merge ana 11:00–11:30 r2",
	"waiting_for_review rok 11:30–12:00 r2",
	"ready_to_merge ana 12:00–12:30 r2",
	"merged none 12:30–… r2",
}

func pick(events []TimelineEvent, idx ...int) []TimelineEvent {
	out := []TimelineEvent{}
	for _, i := range idx {
		if i < len(events) {
			out = append(out, events[i])
		}
	}
	return out
}

func cat(lists ...[]TimelineEvent) []TimelineEvent {
	out := []TimelineEvent{}
	for _, l := range lists {
		out = append(out, l...)
	}
	return out
}

func minutesOf(r ReplayResult) []int {
	out := []int{}
	for _, i := range r.Intervals {
		out = append(out, i.WorkingMinutes)
	}
	return out
}

func handBackAction() BaltoAction { return BaltoAction{Type: ActionHandBack} }
func assign(reviewer string, others ...string) BaltoAction {
	a := BaltoAction{Type: ActionAssignReviewer, Reviewer: reviewer}
	if len(others) > 0 {
		a.Others = others
	}
	return a
}

func TestTimesComeFromGitLab(t *testing.T) {
	t.Run("UC-04 buildTimeline: times come from GitLab", func(t *testing.T) {
		t.Run("UC-04: the whole lifecycle becomes intervals, each with its holder and round", func(t *testing.T) {
			result := replay(promptEvents())
			eq(t, shape(result), expectedShape)
			eq(t, minutesOf(result), []int{10, 50, 40, 20, 30, 30, 30, 0})
			eq(t, result.State, StateMerged)
			eq(t, result.Holder, Holder{Kind: HolderNone})
			eq(t, result.Round, 2)
			eq(t, result.AccountableHuman, ptr(person(ana)))
			eq(t, result.NamedReviewers, []Person{person(rok)})
			eq(t, result.Intervals[1].Holder, reviewersHolder(person(rok)))
		})

		t.Run("UC-04 A4 late-observation test: the same history observed promptly and observed hours late gives the same intervals", func(t *testing.T) {
			prompt := replay(promptEvents())
			late := replay([]TimelineEvent{
				seen("late", at("15:00"), join([]om{withActivity(upTo(9)), withState(StatusMerged), withReviewers(reviewers(rv{rok, ReviewApproved}))}, approvedAll(rok))...),
			})
			eq(t, late.Intervals, prompt.Intervals)
			eq(t, shape(late), expectedShape)
			eq(t, late.Round, prompt.Round)
			eq(t, late.FirstResponseMinutes, prompt.FirstResponseMinutes)
			eq(t, late.TimeInReviewMinutes, prompt.TimeInReviewMinutes)
		})

		t.Run("UC-04 A4 late-observation test: seen partly on time and partly late also gives the same intervals", func(t *testing.T) {
			all := promptEvents()
			for _, kept := range [][]int{{0, 8}, {1, 4, 8}, {2, 6, 8}, {8, 0}, {0, 3, 5, 7, 8}} {
				eq(t, shape(replay(pick(all, kept...))), expectedShape)
			}
		})

		t.Run("UC-04 A4: an approval given yesterday evening and seen this morning is placed at GitLab's time", func(t *testing.T) {
			friday := "2026-11-20" // the working day before Monday the 23rd
			result := replay([]TimelineEvent{
				seen("a", at("16:00", friday),
					withActivity(acts([]actT{{ActivityMarkedReady, ana, at("15:00", friday)}, {ActivityReviewRequested, ana, at("15:30", friday)}})),
					withReviewers(reviewers(rv{rok, ReviewUnreviewed}))),
				seen("b", at("09:05"), join([]om{
					withActivity(acts([]actT{
						{ActivityMarkedReady, ana, at("15:00", friday)},
						{ActivityReviewRequested, ana, at("15:30", friday)},
						{ActivityApproved, rok, at("16:45", friday)},
					})),
					withReviewers(reviewers(rv{rok, ReviewApproved})),
				}, approvedAll(rok))...),
			})
			var waiting *TimelineInterval
			for i := range result.Intervals {
				if result.Intervals[i].State == StateWaitingForReview {
					waiting = &result.Intervals[i]
					break
				}
			}
			if waiting == nil {
				t.Fatal("no waiting interval")
			}
			eq(t, waiting.EndedAt, sp(at("16:45", friday)))
			eq(t, waiting.WorkingMinutes, 75)
			eq(t, result.State, StateReadyToMerge)
			eq(t, result.FirstResponseMinutes, ip(75))
		})

		t.Run("UC-04: where GitLab gives no time for a change, the step is placed when the observation was received", func(t *testing.T) {
			activity := acts([]actT{{ActivityMarkedReady, ana, at("09:00")}, {ActivityReviewRequested, ana, at("09:10")}})
			r := withReviewers(reviewers(rv{rok, ReviewUnreviewed}))
			result := replay([]TimelineEvent{
				seen("a", at("09:12"), withActivity(activity), r, updated(at("09:10"))),
				// The pipeline fails: GitLab's activity has no entry for it.
				seen("b", at("09:40"), withActivity(activity), r, withPipeline(PipelineFailed), updated(at("09:10"))),
				seen("c", at("10:20"), withActivity(activity), r, withPipeline(PipelineRunning), updated(at("09:10"))),
				seen("d", at("10:25"), withActivity(activity), r, withPipeline(PipelineSuccess), updated(at("09:10"))),
			})
			eq(t, shape(result), []string{
				"needs_reviewer nobody 09:00–09:10 r1",
				"waiting_for_review rok 09:10–09:40 r1",
				"with_author ana 09:40–10:20 r1",
				"automated_checks automation 10:20–10:25 r1",
				"waiting_for_review rok 10:25–… r1",
			})
			eq(t, result.Intervals[3].WorkingMinutes, 0)
		})

		t.Run("UC-04: a reviewer, an approval and a merge without an activity entry are placed at the time received", func(t *testing.T) {
			result := replay([]TimelineEvent{
				seen("a", at("09:05"), withActivity(acts([]actT{{ActivityMarkedReady, ana, at("09:00")}}))),
				seen("b", at("09:30"), withReviewers(reviewers(rv{rok, ReviewUnreviewed})), updated(at("09:29"))),
				seen("c", at("10:15"), join([]om{withReviewers(reviewers(rv{rok, ReviewApproved}))}, approvedAll(rok), []om{updated(at("10:14"))})...),
				seen("d", at("11:00"), join([]om{withState(StatusMerged), withReviewers(reviewers(rv{rok, ReviewApproved}))}, approvedAll(rok), []om{updated(at("10:59"))})...),
			})
			eq(t, shape(result), []string{
				"needs_reviewer nobody 09:00–09:30 r1",
				"waiting_for_review rok 09:30–10:15 r1",
				"ready_to_merge ana 10:15–11:00 r1",
				"merged none 11:00–… r1",
			})
		})

		t.Run("UC-04 A1: a draft is with the author until GitLab says it was marked ready", func(t *testing.T) {
			result := replay([]TimelineEvent{
				seen("a", at("09:00"), withDraft(true)),
				seen("b", at("11:00"), withActivity(acts([]actT{{ActivityMarkedReady, ana, at("10:00")}}))),
			})
			eq(t, shape(result), []string{"draft ana 09:00–10:00 r1", "needs_reviewer nobody 10:00–… r1"})
			// Back to draft: the clocks stop.
			again := replay([]TimelineEvent{
				seen("a", at("09:00"), withDraft(true)),
				seen("b", at("11:00"), withActivity(acts([]actT{{ActivityMarkedReady, ana, at("10:00")}}))),
				seen("c", at("11:30"), withDraft(true), withActivity(acts([]actT{{ActivityMarkedReady, ana, at("10:00")}, {ActivityMarkedDraft, ana, at("11:20")}}))),
			})
			eq(t, shape(again), []string{"draft ana 09:00–10:00 r1", "needs_reviewer nobody 10:00–11:20 r1", "draft ana 11:20–… r1"})
		})

		t.Run("UC-04: closing and reopening follow GitLab's times", func(t *testing.T) {
			activity := acts([]actT{{ActivityMarkedReady, ana, at("09:00")}, {ActivityClosed, ana, at("10:00")}, {ActivityReopened, ana, at("11:00")}})
			eq(t, shape(replay([]TimelineEvent{seen("a", at("12:00"), withActivity(activity))})), []string{
				"needs_reviewer nobody 09:00–10:00 r1",
				"closed none 10:00–11:00 r1",
				"needs_reviewer nobody 11:00–… r1",
			})
		})

		t.Run("UC-04: with no events there is no timeline", func(t *testing.T) {
			result := replay([]TimelineEvent{})
			eq(t, result.Intervals, []TimelineInterval{})
			if result.Latest != nil {
				t.Errorf("latest %v, want nil", result.Latest)
			}
			eq(t, result.Holder, Holder{Kind: HolderNone})
		})
	})
}

func ptr[T any](v T) *T { return &v }

func TestIdempotentAndOrdered(t *testing.T) {
	t.Run("UC-04 buildTimeline: idempotent and ordered", func(t *testing.T) {
		t.Run("UC-04 E2: duplicate events and events given in any order change nothing", func(t *testing.T) {
			events := cat(promptEvents(), []TimelineEvent{act("h", at("10:35"), handBackAction()), act("n", at("09:05"), assign("m-rok"))})
			straight := replay(events)
			reversedEvents := []TimelineEvent{}
			for i := len(events) - 1; i >= 0; i-- {
				reversedEvents = append(reversedEvents, events[i])
			}
			reversed := replay(reversedEvents)
			shuffled := replay(pick(events, 3, 9, 0, 7, 10, 1, 5, 8, 2, 6, 4))
			doubled := replay(cat(events, events))
			// The same observations sent again later under new ids, as a second browser would.
			again := []TimelineEvent{}
			for _, e := range promptEvents() {
				if e.Kind == EventObservation {
					e.ID += "-again"
					e.ReceivedAt = at("14:00")
				}
				again = append(again, e)
			}
			resent := replay(cat(events, again))
			for _, other := range []ReplayResult{reversed, shuffled, doubled} {
				eq(t, other, straight)
			}
			eq(t, resent.Intervals, straight.Intervals)
			eq(t, shape(straight)[:4], []string{
				"needs_reviewer nobody 09:00–09:05 r1",
				"waiting_for_review rok 09:05–10:00 r1",
				"with_author ana 10:00–10:35 r1",
				"waiting_for_review rok 10:35–11:00 r2",
			})
		})

		t.Run("UC-04 E2: an older observation does not change the state", func(t *testing.T) {
			fresh := []TimelineEvent{
				seen("a", at("09:11"), withActivity(upTo(2)), withReviewers(reviewers(rv{rok, ReviewUnreviewed}))),
				seen("b", at("10:01"), withActivity(upTo(3)), withReviewers(reviewers(rv{rok, ReviewRequestedChanges}))),
			}
			// A tab that was open since 09:11 reports what it still shows, half an hour after the newer one.
			stale := seen("stale", at("10:30"), withActivity(upTo(2)), withReviewers(reviewers(rv{rok, ReviewUnreviewed})), withPipeline(PipelineFailed), updated(at("09:10")))
			without := replay(fresh)
			withStale := replay(cat(fresh, []TimelineEvent{stale}))
			eq(t, withStale, without)
			eq(t, withStale.State, StateWithAuthor)
		})

		t.Run("UC-04 E4: of two observations the newer gitlabUpdatedAt wins", func(t *testing.T) {
			older := seen("older", at("10:00"), withTitle("Older title"), updated(at("09:30")), withReviewers(reviewers(rv{rok, ReviewUnreviewed})))
			newer := seen("newer", at("09:50"), withTitle("Newer title"), updated(at("09:45")), withReviewers(reviewers(rv{iva, ReviewUnreviewed})))
			for _, events := range [][]TimelineEvent{{older, newer}, {newer, older}} {
				result := replay(events)
				eq(t, result.Latest.Title, "Newer title")
				eq(t, result.NamedReviewers, []Person{person(iva)})
			}
			// With the same GitLab update time, the one received later wins: GitLab does not move the
			// update time for a pipeline result.
			same := replay([]TimelineEvent{
				seen("x", at("10:00"), updated(at("09:30")), withPipeline(PipelineRunning)),
				seen("y", at("10:10"), updated(at("09:30")), withPipeline(PipelineFailed)),
			})
			eq(t, same.Latest.Pipeline, PipelineFailed)
			eq(t, same.State, StateWithAuthor)
		})

		t.Run("UC-23 E5: excluded events are skipped", func(t *testing.T) {
			events := promptEvents()
			excluded := replay(events, func(in *ReplayInput) { in.ExcludedEventIDs = []string{"p3", "p4", "p5", "p6", "p7", "p8", "p9"} })
			eq(t, shape(excluded), []string{"needs_reviewer nobody 09:00–09:10 r1", "waiting_for_review rok 09:10–… r1"})
			eq(t, excluded, replay(events[:2]))
			// An excluded action is skipped too.
			hb := act("h", at("10:10"), handBackAction())
			three := events[:3]
			eq(t, replay(cat(three, []TimelineEvent{hb})).State, StateWaitingForReview)
			eq(t, replay(cat(three, []TimelineEvent{hb}), func(in *ReplayInput) { in.ExcludedEventIDs = []string{"h"} }).State, StateWithAuthor)
		})
	})
}

func TestRoundsAndHandBacks(t *testing.T) {
	t.Run("UC-10 buildTimeline: rounds and hand-backs", func(t *testing.T) {
		three := func() []TimelineEvent { return promptEvents()[:3] }

		t.Run(`UC-10: "Hand back" in Balto returns the MR to the same reviewer and starts a new round`, func(t *testing.T) {
			result := replay(cat(three(), []TimelineEvent{act("h", at("10:20"), handBackAction())}))
			eq(t, last(shape(result), 2), []string{"with_author ana 10:00–10:20 r1", "waiting_for_review rok 10:20–… r2"})
			eq(t, result.Round, 2)
			eq(t, result.Holder, reviewersHolder(person(rok)))
		})

		t.Run("UC-10 step 1: while a reviewer's answer waits on the author, the result names that reviewer; after the hand-back nobody", func(t *testing.T) {
			waiting := replay(promptEvents()[:3])
			eq(t, waiting.State, StateWithAuthor)
			eq(t, waiting.AnsweredBy, []Person{person(rok)})
			back := replay(cat(promptEvents()[:3], []TimelineEvent{act("h", at("10:35"), handBackAction())}))
			eq(t, back.AnsweredBy, []Person{})
		})

		t.Run("UC-08 A2: an urgent mark carries its reason and changes neither holder nor round", func(t *testing.T) {
			plain := replay(promptEvents()[:2])
			urgent := replay(cat(promptEvents()[:2], []TimelineEvent{act("u", at("09:30"), BaltoAction{Type: ActionMarkUrgent, Reason: sp("incident")})}))
			eq(t, shape(urgent), shape(plain))
		})

		t.Run(`UC-10: a later observation that still shows "requested changes" does not undo the hand-back`, func(t *testing.T) {
			result := replay(cat(three(), []TimelineEvent{
				act("h", at("10:20"), handBackAction()),
				seen("later", at("10:50"), withActivity(upTo(4)), withReviewers(reviewers(rv{rok, ReviewRequestedChanges}))),
			}))
			eq(t, result.State, StateWaitingForReview)
			eq(t, result.Round, 2)
		})

		t.Run("UC-10: handing back twice, in Balto and in GitLab, starts one round", func(t *testing.T) {
			result := replay(cat(three(), []TimelineEvent{
				act("h", at("10:20"), handBackAction()),
				act("h2", at("10:21"), handBackAction()),
				seen("p5", at("10:41"), withActivity(upTo(5)), withReviewers(reviewers(rv{rok, ReviewUnreviewed}))),
			}))
			eq(t, result.Round, 2)
			eq(t, last(shape(result), 1), []string{"waiting_for_review rok 10:20–… r2"})
		})

		t.Run("UC-10: a hand-back with nothing to hand back changes nothing", func(t *testing.T) {
			two := promptEvents()[:2]
			eq(t, replay(cat(two, []TimelineEvent{act("h", at("09:30"), handBackAction())})), replay(two))
		})

		t.Run("UC-10 E2: a re-request in GitLab starts a new round at GitLab's time", func(t *testing.T) {
			result := replay(promptEvents()[:5])
			eq(t, last(shape(result), 2), []string{"with_author ana 10:00–10:40 r1", "waiting_for_review rok 10:40–… r2"})
		})

		t.Run("UC-10 E2: a re-request without an activity entry is placed when it was seen", func(t *testing.T) {
			result := replay(cat(three(), []TimelineEvent{seen("x", at("10:45"), withActivity(upTo(3)), withReviewers(reviewers(rv{rok, ReviewUnreviewed})), updated(at("10:44")))}))
			eq(t, last(shape(result), 2), []string{"with_author ana 10:00–10:45 r1", "waiting_for_review rok 10:45–… r2"})
		})

		t.Run("UC-10: every hand-back starts a round", func(t *testing.T) {
			activity := historyPlus(5, actT{ActivityReviewSubmitted, rok, at("11:00")}, actT{ActivityReviewRequested, ana, at("11:20")})
			result := replay([]TimelineEvent{seen("a", at("12:00"), withActivity(acts(activity)), withReviewers(reviewers(rv{rok, ReviewUnreviewed})))})
			eq(t, result.Round, 3)
			eq(t, last(shape(result), 3), []string{
				"waiting_for_review rok 10:40–11:00 r2",
				"with_author ana 11:00–11:20 r2",
				"waiting_for_review rok 11:20–… r3",
			})
		})

		t.Run("UC-10 A1: a push without a hand-back leaves the MR with the author", func(t *testing.T) {
			result := replay(promptEvents()[:4])
			eq(t, result.State, StateWithAuthor)
			eq(t, result.Round, 1)
		})

		t.Run("UC-10 A2: approved with comments is ready to merge and starts no round", func(t *testing.T) {
			activity := acts(historyPlus(2, actT{ActivityReviewSubmitted, rok, at("10:00")}, actT{ActivityApproved, rok, at("10:00")}))
			result := replay([]TimelineEvent{
				seen("a", at("10:05"), join([]om{withActivity(activity), withReviewers(reviewers(rv{rok, ReviewApproved}))}, approvedAll(rok))...),
			})
			eq(t, result.State, StateReadyToMerge)
			eq(t, result.Round, 1)
			// GitLab may record the comments a moment after the approval.
			after := acts(historyPlus(2, actT{ActivityApproved, rok, at("10:00")}, actT{ActivityReviewSubmitted, rok, "2026-11-23T10:00:02.000Z"}))
			later := replay([]TimelineEvent{
				seen("a", at("10:05"), join([]om{withActivity(after), withReviewers(reviewers(rv{rok, ReviewApproved}))}, approvedAll(rok))...),
			})
			eq(t, later.State, StateReadyToMerge)
			eq(t, later.Round, 1)
		})

		t.Run("UC-10 E1: a push that removes approvals returns the MR to the approvers", func(t *testing.T) {
			result := replay(promptEvents()[:7])
			eq(t, last(shape(result), 2), []string{"ready_to_merge ana 11:00–11:30 r2", "waiting_for_review rok 11:30–… r2"})
			eq(t, result.Holder, reviewersHolder(person(rok)))
			// A push that leaves the approval in place changes nothing.
			kept := replay(cat(promptEvents()[:6], []TimelineEvent{
				seen("k", at("11:31"), join([]om{withActivity(upTo(7)), withReviewers(reviewers(rv{rok, ReviewApproved}))}, approvedAll(rok))...),
			}))
			eq(t, kept.State, StateReadyToMerge)
		})

		t.Run("UC-10 E1: an approval removal that GitLab records is placed at its own time", func(t *testing.T) {
			activity := acts(historyPlus(6, actT{ActivityApprovalRemoved, rok, at("11:10")}))
			result := replay([]TimelineEvent{seen("a", at("13:00"), withActivity(activity), withReviewers(reviewers(rv{rok, ReviewUnreviewed})))})
			eq(t, last(shape(result), 2), []string{"ready_to_merge ana 11:00–11:10 r2", "waiting_for_review rok 11:10–… r2"})
		})
	})
}

func TestReviewersAnswer(t *testing.T) {
	t.Run("UC-06 buildTimeline: the reviewer's answer", func(t *testing.T) {
		requested := acts(history[:2])

		t.Run("UC-06 A3: a review that is started but not submitted keeps the MR with the reviewer", func(t *testing.T) {
			result := replay([]TimelineEvent{
				seen("a", at("09:11"), withActivity(requested), withReviewers(reviewers(rv{rok, ReviewUnreviewed}))),
				seen("b", at("09:40"), withActivity(requested), withReviewers(reviewers(rv{rok, ReviewStarted})), updated(at("09:39"))),
			})
			eq(t, shape(result), []string{"needs_reviewer nobody 09:00–09:10 r1", "waiting_for_review rok 09:10–… r1"})
			// It does not count as a response.
			eq(t, result.FirstResponseMinutes, (*int)(nil))
		})

		t.Run("UC-06 A2: comments without approval pass the MR to the author", func(t *testing.T) {
			activity := acts(historyPlus(2, actT{ActivityReviewSubmitted, rok, at("09:50")}))
			result := replay([]TimelineEvent{seen("a", at("09:51"), withActivity(activity), withReviewers(reviewers(rv{rok, ReviewReviewed})))})
			eq(t, last(shape(result), 1), []string{"with_author ana 09:50–… r1"})
			eq(t, result.FirstResponseMinutes, ip(40))
			// The same seen as a reviewer state only, with no activity entry: placed when received.
			untimed := replay([]TimelineEvent{
				seen("a", at("09:11"), withActivity(requested), withReviewers(reviewers(rv{rok, ReviewUnreviewed}))),
				seen("b", at("09:55"), withActivity(requested), withReviewers(reviewers(rv{rok, ReviewReviewed})), updated(at("09:54"))),
			})
			eq(t, last(shape(untimed), 1), []string{"with_author ana 09:55–… r1"})
			eq(t, untimed.FirstResponseMinutes, ip(45))
		})

		t.Run("UC-06: a review submitted by someone who is not a named reviewer does not pass the MR to the author", func(t *testing.T) {
			activity := acts(historyPlus(2, actT{ActivityReviewSubmitted, iva, at("09:50")}, actT{ActivityReviewSubmitted, ana, at("09:55")}))
			result := replay([]TimelineEvent{seen("a", at("10:00"), withActivity(activity), withReviewers(reviewers(rv{rok, ReviewUnreviewed})))})
			eq(t, result.State, StateWaitingForReview)
			eq(t, result.FirstResponseMinutes, (*int)(nil))
		})

		t.Run("UC-06: first-response time and time in review are counted in working minutes", func(t *testing.T) {
			result := replay(promptEvents())
			eq(t, result.FirstResponseMinutes, ip(50)) // 09:10 → 10:00
			eq(t, result.TimeInReviewMinutes, 100)     // 50 + 20 + 30, across rounds
		})

		t.Run("UC-06: two required approvals make each pending approver a holder", func(t *testing.T) {
			both := reviewers(rv{rok, ReviewUnreviewed}, rv{iva, ReviewUnreviewed})
			result := replay([]TimelineEvent{
				seen("a", at("09:11"), withActivity(acts(history[:2])), withReviewers(both), required(ip(2))),
				seen("b", at("10:01"),
					withActivity(acts(historyPlus(2, actT{ActivityApproved, rok, at("10:00")}))),
					withReviewers(reviewers(rv{rok, ReviewApproved}, rv{iva, ReviewUnreviewed})),
					approvedBy(rok), required(ip(1))),
				seen("c", at("11:01"),
					withActivity(acts(historyPlus(2, actT{ActivityApproved, rok, at("10:00")}, actT{ActivityApproved, iva, at("11:00")}))),
					withReviewers(reviewers(rv{rok, ReviewApproved}, rv{iva, ReviewApproved})),
					approvedBy(rok, iva), required(ip(0))),
			})
			eq(t, shape(result)[1:], []string{
				"waiting_for_review rok+iva 09:10–10:00 r1",
				"waiting_for_review iva 10:00–11:00 r1",
				"ready_to_merge ana 11:00–… r1",
			})
			eq(t, result.TimeInReviewMinutes, 110)
		})
	})
}

func TestNamedReviewer(t *testing.T) {
	t.Run("UC-05 buildTimeline: the named reviewer", func(t *testing.T) {
		ready := func() TimelineEvent { return seen("a", at("09:01"), withActivity(upTo(1))) }
		rokNamed := Person{MemberID: sp("m-rok"), GitlabUsername: "rok", Name: ""}

		t.Run("UC-05: with no reviewer in Balto or GitLab the MR needs a reviewer and nobody holds it", func(t *testing.T) {
			result := replay([]TimelineEvent{ready()})
			eq(t, result.State, StateNeedsReviewer)
			eq(t, result.Holder, nobody)
			eq(t, result.NamedReviewers, []Person{})
		})

		t.Run("UC-05: a reviewer named in Balto holds the MR from the moment of the assignment", func(t *testing.T) {
			result := replay([]TimelineEvent{ready(), act("n", at("09:05"), assign("m-rok"), "m-ana")})
			eq(t, shape(result), []string{"needs_reviewer nobody 09:00–09:05 r1", "waiting_for_review rok 09:05–… r1"})
			eq(t, result.NamedReviewers, []Person{rokNamed})
			// Once GitLab shows the same person, nothing changes.
			shown := replay([]TimelineEvent{
				ready(),
				act("n", at("09:05"), assign("m-rok")),
				seen("b", at("09:20"), withActivity(upTo(1)), withReviewers(reviewers(rv{rok, ReviewUnreviewed})), updated(at("09:19"))),
			})
			eq(t, shape(shown), shape(result))
			eq(t, shown.NamedReviewers, []Person{person(rok)})
		})

		t.Run("UC-05: a reviewer Balto named, whom GitLab never showed on this MR, carries the name the team knows", func(t *testing.T) {
			named := []ReplayMember{{ID: "m-ana", GitlabUsername: sp("ana")}, {ID: "m-rok", GitlabUsername: sp("rok"), Name: "Rok Novak"}}
			result := replay([]TimelineEvent{ready(), act("n", at("09:05"), assign("m-rok"))}, func(in *ReplayInput) { in.Members = named })
			eq(t, result.NamedReviewers, []Person{{MemberID: sp("m-rok"), GitlabUsername: "rok", Name: "Rok Novak"}})
		})

		t.Run("UC-05: the approval of a reviewer named only in Balto counts", func(t *testing.T) {
			result := replay([]TimelineEvent{
				ready(),
				act("n", at("09:05"), assign("m-rok")),
				seen("b", at("10:01"), join([]om{withActivity(acts(historyPlus(1, actT{ActivityApproved, rok, at("10:00")})))}, approvedAll(rok))...),
			})
			eq(t, last(shape(result), 2), []string{"waiting_for_review rok 09:05–10:00 r1", "ready_to_merge ana 10:00–… r1"})
			eq(t, result.FirstResponseMinutes, ip(55))
		})

		t.Run("UC-06 A5: a member who takes the MR over holds it although GitLab still shows the earlier reviewer", func(t *testing.T) {
			shown := []om{withActivity(upTo(1)), withReviewers(reviewers(rv{iva, ReviewUnreviewed}))}
			result := replay([]TimelineEvent{
				ready(),
				seen("b", at("09:10"), join(shown, []om{updated(at("09:09"))})...),
				act("take", at("14:00"), assign("m-rok"), "m-rok"),
				// GitLab's reviewer field has not changed: the take-over stands.
				seen("c", at("14:30"), join(shown, []om{updated(at("14:29"))})...),
			})
			eq(t, shape(result), []string{
				"needs_reviewer nobody 09:00–09:10 r1",
				"waiting_for_review iva 09:10–14:00 r1",
				"waiting_for_review rok 14:00–… r1",
			})
			eq(t, result.NamedReviewers, []Person{rokNamed})
		})

		t.Run("UC-06 A5, UC-05 E2: after a take-over, a reviewer GitLab shows later wins again", func(t *testing.T) {
			eva := user("eva")
			result := replay([]TimelineEvent{
				ready(),
				seen("b", at("09:10"), withActivity(upTo(1)), withReviewers(reviewers(rv{iva, ReviewUnreviewed})), updated(at("09:09"))),
				act("take", at("14:00"), assign("m-rok"), "m-rok"),
				seen("c", at("15:00"), withActivity(upTo(1)), withReviewers(reviewers(rv{eva, ReviewUnreviewed})), updated(at("14:59"))),
			})
			eq(t, last(shape(result), 2), []string{"waiting_for_review rok 14:00–15:00 r1", "waiting_for_review eva 15:00–… r1"})
		})

		asked := func() TimelineEvent {
			return seen("b", at("09:10"), withActivity(upTo(1)), withReviewers(reviewers(rv{iva, ReviewUnreviewed})), updated(at("09:09")))
		}

		t.Run("UC-07 A1: a commitment is the reviewer's first response, leaves the MR with them, and is reported with its round", func(t *testing.T) {
			result := replay([]TimelineEvent{ready(), asked(), act("c", at("09:40"), BaltoAction{Type: ActionCommit, Reviewer: "m-iva", PromisedFor: at("15:00")}, "m-iva")})
			eq(t, last(shape(result), 1), []string{"waiting_for_review iva 09:10–… r1"})
			eq(t, result.FirstResponseMinutes, ip(30))
			eq(t, result.Commitments, []Commitment{{MemberID: "m-iva", PromisedFor: at("15:00"), Round: 1, At: at("09:40")}})
			eq(t, replay([]TimelineEvent{ready()}).Commitments, []Commitment{})
		})

		t.Run("UC-07: a hand-off passes the MR to the new reviewer, who holds it from that moment, and counts as a response", func(t *testing.T) {
			reason := HandOffNoCapacity
			result := replay([]TimelineEvent{
				ready(),
				asked(),
				act("h", at("10:00"), BaltoAction{Type: ActionHandOff, From: "m-iva", To: sp("m-rok"), Reason: sp("no_capacity")}, "m-iva"),
				// GitLab's reviewer field still shows the earlier reviewer: the hand-off stands.
				seen("c", at("10:30"), withActivity(upTo(1)), withReviewers(reviewers(rv{iva, ReviewUnreviewed})), updated(at("10:29"))),
			})
			eq(t, last(shape(result), 2), []string{"waiting_for_review iva 09:10–10:00 r1", "waiting_for_review rok 10:00–… r1"})
			eq(t, result.FirstResponseMinutes, ip(50))
			eq(t, result.HandOffs, []HandOff{{From: "m-iva", To: sp("m-rok"), Reason: &reason, At: at("10:00")}})
			// The time in review keeps running across the hand-off (UC-07 step 5).
			eq(t, result.TimeInReviewMinutes, 50+420)
		})

		t.Run(`UC-07 E1: a reviewer who returns the MR leaves it in "Needs reviewer", whatever GitLab still shows`, func(t *testing.T) {
			result := replay([]TimelineEvent{ready(), asked(), act("h", at("10:00"), BaltoAction{Type: ActionHandOff, From: "m-iva", To: nil, Reason: nil}, "m-iva")})
			eq(t, last(shape(result), 2), []string{"waiting_for_review iva 09:10–10:00 r1", "needs_reviewer nobody 10:00–… r1"})
			eq(t, result.NamedReviewers, []Person{})
		})

		t.Run("UC-07: with two reviewers, the one who hands off is replaced and the other stays", func(t *testing.T) {
			result := replay([]TimelineEvent{
				ready(),
				act("n", at("09:05"), assign("m-iva", "m-new")),
				act("h", at("10:00"), BaltoAction{Type: ActionHandOff, From: "m-iva", To: sp("m-rok"), Reason: sp("wrong_person")}, "m-iva"),
			})
			ids := []string{}
			for _, p := range result.NamedReviewers {
				ids = append(ids, *p.MemberID)
			}
			eq(t, ids, []string{"m-new", "m-rok"})
		})

		t.Run("UC-07 A2: a snooze is private and changes nothing on the timeline", func(t *testing.T) {
			plain := replay([]TimelineEvent{ready(), asked()})
			snoozed := replay([]TimelineEvent{ready(), asked(), act("s", at("09:30"), BaltoAction{Type: ActionSnooze, Member: "m-iva", Until: at("13:00")}, "m-iva")})
			eq(t, shape(snoozed), shape(plain))
			eq(t, snoozed.FirstResponseMinutes, (*int)(nil))
		})

		t.Run("UC-06 A3: a review started but not submitted leaves the MR with the reviewer, and the result says who started", func(t *testing.T) {
			result := replay([]TimelineEvent{
				ready(),
				seen("b", at("09:10"), withActivity(upTo(1)), withReviewers(reviewers(rv{iva, ReviewStarted})), updated(at("09:09"))),
			})
			eq(t, last(shape(result), 1), []string{"waiting_for_review iva 09:10–… r1"})
			eq(t, result.ReviewStarted, []Person{person(iva)})
			eq(t, result.FirstResponseMinutes, (*int)(nil))
			eq(t, replay([]TimelineEvent{ready()}).ReviewStarted, []Person{})
		})

		t.Run("UC-05 E2: when GitLab shows another individual reviewer than Balto named, GitLab's wins", func(t *testing.T) {
			result := replay([]TimelineEvent{
				ready(),
				act("n", at("09:05"), assign("m-rok")),
				seen("b", at("09:30"), withActivity(upTo(1)), withReviewers(reviewers(rv{iva, ReviewUnreviewed})), updated(at("09:29"))),
			})
			eq(t, shape(result), []string{
				"needs_reviewer nobody 09:00–09:05 r1",
				"waiting_for_review rok 09:05–09:30 r1",
				"waiting_for_review iva 09:30–… r1",
			})
			eq(t, result.NamedReviewers, []Person{person(iva)})
		})

		t.Run("UC-05: a service account set as reviewer in GitLab is not a named reviewer", func(t *testing.T) {
			result := replay([]TimelineEvent{seen("a", at("09:01"), withActivity(upTo(1)), withReviewers(reviewers(rv{user("ai-reviewer", true), ReviewReviewed})))})
			eq(t, result.State, StateNeedsReviewer)
		})
	})
}

func TestAccountableHuman(t *testing.T) {
	t.Run("UC-04 buildTimeline: the accountable human", func(t *testing.T) {
		t.Run("UC-04 A2: for an MR opened by a service account the accountable human is the assignee", func(t *testing.T) {
			result := replay([]TimelineEvent{seen("a", at("09:01"), withAuthor(agent), withAssignees(ana), withDraft(true))})
			eq(t, result.AgentAuthored, true)
			eq(t, result.AccountableHuman, ptr(person(ana)))
			eq(t, result.Holder, authorHolder(person(ana)))
			eq(t, result.AuthorOutsideTeam, false)
		})

		t.Run(`UC-04 E5: a service account's MR with no assignee has holder nobody wherever the row says "author"`, func(t *testing.T) {
			draft := replay([]TimelineEvent{seen("a", at("09:01"), withAuthor(agent), withDraft(true))})
			eq(t, draft.AccountableHuman, (*Person)(nil))
			eq(t, draft.AgentAuthored, true)
			eq(t, draft.State, StateDraft)
			eq(t, draft.Holder, nobody)
			eq(t, draft.Intervals[0].WorkingMinutes, 0)

			failed := replay([]TimelineEvent{seen("a", at("09:01"), withAuthor(agent), withPipeline(PipelineFailed))})
			eq(t, failed.State, StateWithAuthor)
			eq(t, failed.Holder, nobody)

			// Once someone is assigned, they hold it.
			owned := replay([]TimelineEvent{
				seen("a", at("09:01"), withAuthor(agent), withPipeline(PipelineFailed)),
				seen("b", at("09:30"), withAuthor(agent), withPipeline(PipelineFailed), withAssignees(iva), updated(at("09:29"))),
			})
			eq(t, shape(owned), []string{"with_author nobody 09:01–09:30 r1", "with_author iva 09:30–… r1"})
		})

		t.Run("UC-04 A3: an author who is not a member of the team is tracked and flagged", func(t *testing.T) {
			guest := user("guest")
			result := replay([]TimelineEvent{seen("a", at("09:01"), withAuthor(guest), withDraft(true))})
			eq(t, result.AccountableHuman, &Person{MemberID: nil, GitlabUsername: "guest", Name: "Guest"})
			eq(t, result.AuthorOutsideTeam, true)
			eq(t, result.AgentAuthored, false)
		})

		t.Run("UC-04: GitLab usernames match members whatever their letter case", func(t *testing.T) {
			result := replay([]TimelineEvent{seen("a", at("09:01"), withAuthor(GitLabUserRef{Username: "Ana", Name: "Ana"}), withDraft(true))})
			eq(t, result.AccountableHuman.MemberID, sp("m-ana"))
		})
	})
}

func TestWorkingMinutesInHoldersHours(t *testing.T) {
	t.Run("UC-04 buildTimeline: working minutes are counted in the holder's hours", func(t *testing.T) {
		withHours := func(over func(h *clock.WorkingHours)) clock.WorkingHours {
			h := utcHours
			over(&h)
			return h
		}

		t.Run("UC-04: each interval is counted in its own holder's working hours", func(t *testing.T) {
			byMember := map[string]clock.WorkingHours{
				"m-ana": withHours(func(h *clock.WorkingHours) { h.Pattern = weekdays("09:00", "17:00") }), // 08:00–16:00 UTC in November
				"m-rok": withHours(func(h *clock.WorkingHours) { h.Pattern = weekdays("15:00", "23:00") }), // 14:00–22:00 UTC in November
			}
			activity := acts([]actT{
				{ActivityMarkedReady, ana, at("07:00")},
				{ActivityReviewRequested, ana, at("09:00")},
				{ActivityChangesRequested, rok, at("15:00")},
			})
			result := BuildTimeline(ReplayInput{
				Events:  []TimelineEvent{seen("a", at("15:01"), withActivity(activity), withReviewers(reviewers(rv{rok, ReviewRequestedChanges})))},
				Members: members,
				Hours: func(member string) clock.WorkingHours {
					if h, ok := byMember[member]; ok {
						return h
					}
					return utcHours
				},
				Now: at("18:00"),
			})
			eq(t, shape(result), []string{
				"needs_reviewer nobody 07:00–09:00 r1",
				"waiting_for_review rok 09:00–15:00 r1",
				"with_author ana 15:00–… r1",
			})
			// Unowned time in the author's hours (08:00–09:00), review in Rok's (14:00–15:00),
			// and the open interval up to `now` in Ana's (15:00–16:00).
			eq(t, minutesOf(result), []int{60, 60, 60})
			eq(t, result.FirstResponseMinutes, ip(60))
			eq(t, result.TimeInReviewMinutes, 60)
		})

		t.Run("UC-12: time off pauses the holder's clock", func(t *testing.T) {
			off := withHours(func(h *clock.WorkingHours) {
				h.TimeOff = []clock.TimeRange{{StartsAt: at("10:00"), EndsAt: at("12:00")}}
			})
			result := BuildTimeline(ReplayInput{
				Events:  promptEvents()[:2],
				Members: members,
				Hours: func(member string) clock.WorkingHours {
					if member == "m-rok" {
						return off
					}
					return utcHours
				},
				Now: at("13:00"),
			})
			eq(t, result.Intervals[1].WorkingMinutes, 110) // 09:10–10:00 and 12:00–13:00
		})

		t.Run("UC-04 A3: someone outside the team is counted Monday to Friday, 09:00–17:00 Bern time, and never looked up", func(t *testing.T) {
			guest := user("guest")
			asked := []string{}
			result := BuildTimeline(ReplayInput{
				Events:  []TimelineEvent{seen("a", at("07:00"), withAuthor(guest), withDraft(true))},
				Members: members,
				Hours: func(member string) clock.WorkingHours {
					asked = append(asked, member)
					return utcHours
				},
				Now: at("10:30"),
			})
			// 09:00 in Bern is 08:00Z in November: 08:00Z–10:30Z.
			eq(t, result.Intervals[0].WorkingMinutes, 150)
			eq(t, asked, []string{})
		})

		t.Run("UC-04: the open interval is counted up to `now`, and `now` is only ever the argument", func(t *testing.T) {
			events := promptEvents()[:2]
			now := func(n string) func(in *ReplayInput) { return func(in *ReplayInput) { in.Now = n } }
			eq(t, replay(events, now(at("09:40"))).Intervals[1].WorkingMinutes, 30)
			eq(t, replay(events, now(at("16:10"))).Intervals[1].WorkingMinutes, 420)
			eq(t, replay(events, now(at("08:00"))).Intervals[1].WorkingMinutes, 0)
			eq(t, replay(events, now(at("16:10"))).Intervals[1].EndedAt, (*string)(nil))
		})
	})
}

func TestLaneAndAutomatedChecks(t *testing.T) {
	t.Run("UC-16 buildTimeline: lane and automated checks as inputs", func(t *testing.T) {
		findings := &AiFindings{Open: 2}
		ready := func(over ...om) TimelineEvent {
			return seen("a", at("09:11"), join([]om{withActivity(upTo(2)), withReviewers(reviewers(rv{rok, ReviewUnreviewed}))}, over)...)
		}
		aiOn := func(in *ReplayInput) { in.AiChecksEnabled = true }

		t.Run("UC-16: before Phase 2 the automated checks are the pipeline only", func(t *testing.T) {
			result := replay([]TimelineEvent{ready(withFindings(findings), withEvidence(false))})
			eq(t, result.State, StateWaitingForReview)
		})

		t.Run("UC-16: with AI checks on, an open finding or a missing evidence block keeps the MR with the author", func(t *testing.T) {
			eq(t, replay([]TimelineEvent{ready(withFindings(findings), withEvidence(true))}, aiOn).State, StateWithAuthor)
			eq(t, replay([]TimelineEvent{ready(withEvidence(false))}, aiOn).State, StateWithAuthor)
			eq(t, replay([]TimelineEvent{ready(withEvidence(true))}, aiOn).State, StateWaitingForReview)
		})

		t.Run("UC-16 A3: an MR marked urgent skips the AI parts from that moment", func(t *testing.T) {
			result := replay([]TimelineEvent{ready(withFindings(findings)), act("u", at("09:30"), BaltoAction{Type: ActionMarkUrgent})}, aiOn)
			eq(t, shape(result), []string{"with_author ana 09:00–09:30 r1", "waiting_for_review rok 09:30–… r1"})
		})

		t.Run("UC-04: the lane is an input; in the Low lane a ready MR goes straight to ready to merge", func(t *testing.T) {
			lane := func(l Lane) func(in *ReplayInput) { return func(in *ReplayInput) { in.Lane = l } }
			eq(t, replay([]TimelineEvent{seen("a", at("09:01"), withActivity(upTo(1)))}, lane(LaneLow)).State, StateReadyToMerge)
			eq(t, replay([]TimelineEvent{seen("a", at("09:01"), withActivity(upTo(1)))}, lane(LaneSensitive)).State, StateNeedsReviewer)
			eq(t, replay([]TimelineEvent{seen("a", at("09:01"), withActivity(upTo(1)))}).State, StateNeedsReviewer)
		})
	})
}
