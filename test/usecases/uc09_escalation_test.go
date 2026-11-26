package usecases

// Port of legacy/backend-ts/test/use-cases/uc-09.test.ts: escalate overdue reviews, and the
// reminder ladder's rules. The harness starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in
// Bern. Everyone works 09:00 to 17:00 in Bern.

import (
	"context"
	"reflect"
	"slices"
	"sort"
	"strings"
	"sync"
	"testing"

	"balto/internal/app"
	"balto/internal/domain/core"
	"balto/internal/store"
	"balto/internal/testkit"
)

func uc09UTC(day, clock string) string { return "2026-11-" + day + "T" + clock + ":00.000Z" }

type uc09Setup struct {
	*testkit.ReviewTeamMia
	h     *testkit.Harness
	t     *testing.T
	names map[string]string
}

func newUC09(t *testing.T) (*testkit.Harness, *uc09Setup) {
	h := testkit.New(t)
	s := &uc09Setup{ReviewTeamMia: h.ReviewTeamWithMia(), h: h, t: t}
	s.names = map[string]string{s.TeoID: "teo", s.Ana.MemberID: "ana", s.Ben.MemberID: "ben", s.Mia.MemberID: "mia"}
	return h, s
}

func uc09Reviewer(username, state string) []any {
	if state == "" {
		state = "unreviewed"
	}
	return []any{testkit.Reviewer(username, state)}
}

// notifications are the team's notifications, oldest first.
func (s *uc09Setup) notifications() []core.NotificationDoc {
	s.t.Helper()
	list, err := store.Query[core.NotificationDoc](context.Background(), s.h.DB, core.CNotifications, []store.Filter{store.F("teamId", store.Eq, s.TeamID)})
	if err != nil {
		s.t.Fatal(err)
	}
	sort.SliceStable(list, func(i, j int) bool {
		if list[i].SentAt != list[j].SentAt {
			return list[i].SentAt < list[j].SentAt
		}
		return list[i].ID < list[j].ID
	})
	return list
}

// sent is what was sent, oldest first: the step and who received it.
func (s *uc09Setup) sent() []string {
	s.t.Helper()
	out := []string{}
	for _, n := range s.notifications() {
		if n.Status == "sent" {
			out = append(out, string(n.Step)+" to "+s.names[n.MemberID])
		}
	}
	return out
}

func (s *uc09Setup) reminders(id string) []core.ReminderDoc {
	s.t.Helper()
	list, err := store.Query[core.ReminderDoc](context.Background(), s.h.DB, core.CReminders, []store.Filter{store.F("mergeRequestId", store.Eq, id)})
	if err != nil {
		s.t.Fatal(err)
	}
	return list
}

func (s *uc09Setup) reminder(id, step string) *core.ReminderDoc {
	s.t.Helper()
	for _, r := range s.reminders(id) {
		if string(r.Step) == step {
			return &r
		}
	}
	return nil
}

func (s *uc09Setup) reminderStatus(id, step string) string {
	s.t.Helper()
	r := s.reminder(id, step)
	if r == nil {
		return "(none)"
	}
	return string(r.Status)
}

// openID is the id of the team's open MR with the reference, from Home.
func (s *uc09Setup) openID(reference string) string {
	s.t.Helper()
	for _, m := range s.Get("/api/app/home").Status(s.t, 200).Get(s.t, "open").([]any) {
		row := m.(map[string]any)
		if row["reference"] == reference {
			return row["id"].(string)
		}
	}
	s.t.Fatalf("no open MR %s", reference)
	return ""
}

func uc09Expect(t *testing.T, got, want []string) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("sent %q, want %q", got, want)
	}
}

func TestUC09EscalateOverdueReviews(t *testing.T) {
	t.Run("UC-09 main flow steps 2 and 3: the reviewer is told of the review, reminded once at the target, and the author is offered a reassignment after the buffer", func(t *testing.T) {
		h, s := newUC09(t)
		id := s.Chosen(1, "ana", "", nil)
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"assigned to ana"})

		h.Advance(239)
		s.Chosen(1, "ana", "", nil)
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"assigned to ana"})

		h.Advance(2)
		s.Chosen(1, "ana", "", nil)
		h.RunWorker()
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"assigned to ana", "target_missed to ana"})

		h.Advance(120)
		s.Chosen(1, "ana", "", nil)
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"assigned to ana", "target_missed to ana", "reassign_offer to teo"})
		if got := testkit.Summary(s.Card(id, nil))["nextAction"]; got != "reassign" {
			t.Fatalf("nextAction %v", got)
		}
	})

	t.Run("UC-09 main flow: a notification says which MR it is about and opens it, and carries no text from GitLab but the title", func(t *testing.T) {
		h, s := newUC09(t)
		push := testkit.NewChannel(true)
		h.Deps.Channels = []app.NotificationChannel{push}
		id := s.Chosen(1, "ana", "", nil)
		h.RunWorker()
		messages := push.Messages()
		if len(messages) != 1 {
			t.Fatalf("%d messages", len(messages))
		}
		if messages[0].To != s.Ana.MemberID {
			t.Fatalf("to %v", messages[0].To)
		}
		testkit.Match(t, messages[0].Message, map[string]any{"step": "assigned", "urgent": false, "title": "Review: PAY-123 Retry failed payouts", "link": "https://balto.test/merge-requests/" + id})
	})

	t.Run("UC-09 A1: while the author holds the MR, the author is reminded after 24 working hours without activity, and the reviewer is not", func(t *testing.T) {
		h, s := newUC09(t)
		s.Chosen(3, "ana", "", nil)
		h.RunWorker()
		h.Advance(20)
		asked := []any{map[string]any{"kind": "changes_requested", "actor": testkit.User("ana", "ana"), "at": h.NowISO()}}
		s.See(map[string]any{"iid": 3, "reviewers": uc09Reviewer("ana", "requested_changes"), "activity": asked})
		// Three working days later, less a minute.
		h.SetNow(uc09UTC("26", "09:19"))
		s.See(map[string]any{"iid": 3, "reviewers": uc09Reviewer("ana", "requested_changes"), "activity": asked})
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"assigned to ana"})
		h.Advance(2)
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"assigned to ana", "author_idle to teo"})
	})

	t.Run("UC-09 A2: a reminder is skipped when the MR had a comment or a push in the last 2 working hours", func(t *testing.T) {
		h, s := newUC09(t)
		id := s.Chosen(4, "ana", "", nil)
		h.RunWorker()
		h.Advance(200)
		commented := []any{map[string]any{"kind": "commented", "actor": testkit.User("ana", "ana"), "at": h.NowISO()}}
		s.See(map[string]any{"iid": 4, "reviewers": uc09Reviewer("ana", ""), "activity": commented})
		h.Advance(41)
		s.See(map[string]any{"iid": 4, "reviewers": uc09Reviewer("ana", ""), "activity": commented})
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"assigned to ana"})
		if got := s.reminderStatus(id, "target_missed"); got != "skipped" {
			t.Fatalf("target_missed %v", got)
		}
	})

	t.Run("UC-09 A4: when the holder's time off starts after the assignment, nobody is reminded: Balto reassigns the review at once and tells the author", func(t *testing.T) {
		h, s := newUC09(t)
		ana, ben, mia := s.Ana, s.Ben, s.Mia
		id := s.Chosen(5, "ana", "", nil)
		h.RunWorker()
		h.Advance(30)
		ana.Post("/api/app/calendar/away", map[string]any{"until": "2026-11-24"}).Status(t, 200)
		h.RunWorker()
		summary := testkit.Summary(s.Card(id, nil))
		if summary["state"] != "waiting_for_review" {
			t.Fatalf("state %v", summary["state"])
		}
		next := testkit.HolderIDs(s.Card(id, nil))
		if len(next) != 1 {
			t.Fatalf("holder %v", next)
		}
		if !slices.Contains([]string{ben.MemberID, mia.MemberID}, next[0]) {
			t.Fatalf("holder %v", next)
		}

		h.RunWorker()
		told := s.sent()
		if !slices.Contains(told, "away_reassigned to teo") {
			t.Fatalf("sent %q", told)
		}
		assigned := 0
		for _, x := range told {
			if strings.HasPrefix(x, "assigned to") {
				assigned++
			}
		}
		if assigned != 2 {
			t.Fatalf("sent %q", told)
		}
		h.Advance(300)
		s.Chosen(5, "ana", "", nil)
		h.RunWorker()
		toAna := []string{}
		for _, x := range s.sent() {
			if strings.HasSuffix(x, "to ana") {
				toAna = append(toAna, x)
			}
		}
		uc09Expect(t, toAna, []string{"assigned to ana"})
	})

	t.Run("UC-09 A5: an approved MR that sits unmerged for 24 working hours reminds its author", func(t *testing.T) {
		h, s := newUC09(t)
		s.Chosen(6, "ben", "", nil)
		h.Advance(10)
		approval := map[string]any{"iid": 6, "reviewers": uc09Reviewer("ben", "approved"), "approvedBy": []any{testkit.User("ben", "ben")}, "approvalsStillRequired": 0, "activity": []any{map[string]any{"kind": "approved", "actor": testkit.User("ben", "ben"), "at": h.NowISO()}}}
		s.See(approval)
		h.RunWorker()
		h.SetNow(uc09UTC("26", "09:11"))
		s.See(approval)
		h.RunWorker()
		if told := s.sent(); !slices.Contains(told, "unmerged to teo") {
			t.Fatalf("sent %q", told)
		}
	})

	t.Run(`UC-09 E1: when delivery fails on every channel the reminder is retried, then marked undelivered, and the author sees "Couldn't reach Ana" with the reassign offer`, func(t *testing.T) {
		h, s := newUC09(t)
		failing := testkit.NewChannel(false)
		h.Deps.Channels = []app.NotificationChannel{failing}
		id := s.Chosen(7, "ana", "", nil)
		h.RunWorker()
		if got := s.reminderStatus(id, "assigned"); got != "scheduled" {
			t.Fatalf("assigned %v", got)
		}
		for i := 0; i < 3; i++ {
			h.Advance(5)
			h.RunWorker()
		}
		if n := len(failing.Messages()); n != 3 {
			t.Fatalf("%d messages", n)
		}
		if got := s.reminderStatus(id, "assigned"); got != "undelivered" {
			t.Fatalf("assigned %v", got)
		}
		uc09Expect(t, s.sent(), []string{})
		statuses := []string{}
		for _, n := range s.notifications() {
			statuses = append(statuses, n.Status)
		}
		if !reflect.DeepEqual(statuses, []string{"undelivered"}) {
			t.Fatalf("statuses %v", statuses)
		}
		card := s.Card(id, s.Client)
		summary := testkit.Summary(card)
		if summary["couldNotReach"] != "Ana" {
			t.Fatalf("couldNotReach %v", summary["couldNotReach"])
		}
		if a := testkit.Strings(summary["allowedActions"]); !slices.Contains(a, "reassign") {
			t.Fatalf("actions %v", a)
		}
		if summary["nextAction"] != "reassign" {
			t.Fatalf("nextAction %v", summary["nextAction"])
		}
	})

	t.Run("UC-09 E1: one channel that delivers is enough", func(t *testing.T) {
		h, s := newUC09(t)
		failing := testkit.NewChannel(false)
		working := testkit.NewChannel(true)
		h.Deps.Channels = []app.NotificationChannel{failing, working}
		id := s.Chosen(7, "ana", "", nil)
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"assigned to ana"})
		if n := len(working.Messages()); n != 1 {
			t.Fatalf("%d messages", n)
		}
		summary := testkit.Summary(s.Card(id, nil))
		if v, ok := summary["couldNotReach"]; !ok || v != nil {
			t.Fatalf("couldNotReach %v (present %v)", v, ok)
		}
	})

	t.Run("UC-09 E2: no reminder goes out on an MR last seen more than 30 minutes ago: a fresh look is asked first, and the reminder is sent once a browser has answered", func(t *testing.T) {
		h, s := newUC09(t)
		id := s.Chosen(8, "ana", "", nil)
		h.RunWorker()
		h.Advance(241)
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"assigned to ana"})
		look := h.Doc(core.CFreshLooks, id)
		if look == nil {
			t.Fatal("no fresh look")
		}
		testkit.Match(t, look, map[string]any{"reason": "before_reminder", "answeredAt": nil})
		if got := testkit.Summary(s.Card(id, nil))["reminderHeld"]; got != true {
			t.Fatalf("reminderHeld %v", got)
		}

		h.Advance(3)
		s.Chosen(8, "ana", "", nil)
		if got := testkit.Summary(s.Card(id, nil))["reminderHeld"]; got != false {
			t.Fatalf("reminderHeld %v", got)
		}
		h.Advance(5)
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"assigned to ana", "target_missed to ana"})
	})

	t.Run("UC-09 E3: a reminder for an MR that was merged between scheduling and sending is cancelled", func(t *testing.T) {
		h, s := newUC09(t)
		id := s.Chosen(9, "ana", "", nil)
		h.RunWorker()
		steps := func(status string) []string {
			out := []string{}
			for _, r := range s.reminders(id) {
				if string(r.Status) == status {
					out = append(out, string(r.Step))
				}
			}
			sort.Strings(out)
			return out
		}
		if got := steps("scheduled"); !reflect.DeepEqual(got, []string{"reassign_offer", "target_missed"}) {
			t.Fatalf("scheduled %v", got)
		}
		h.Advance(241)
		s.See(map[string]any{"iid": 9, "reviewers": uc09Reviewer("ana", ""), "state": "merged"})
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"assigned to ana"})
		if got := steps("scheduled"); len(got) != 0 {
			t.Fatalf("scheduled %v", got)
		}
		if got := steps("cancelled"); !reflect.DeepEqual(got, []string{"reassign_offer", "target_missed"}) {
			t.Fatalf("cancelled %v", got)
		}
	})

	t.Run("The ladder, daily cap: a person gets at most the agreed number of notifications a day; the rest wait for their next working day, and an urgent one is exempt and counted apart", func(t *testing.T) {
		h, s := newUC09(t)
		for _, iid := range []int{1, 2, 3, 4} {
			s.Chosen(iid, "ana", "", nil)
		}
		h.RunWorker()
		if n := len(s.sent()); n != 3 {
			t.Fatalf("sent %q", s.sent())
		}

		// Teo marks the fourth urgent: it goes out at once, in place of the notification that was waiting.
		fourth := s.openID("!4")
		s.Post("/api/app/merge-requests/"+fourth+"/urgent", map[string]any{"reason": "incident"}).Status(t, 200)
		h.RunWorker()
		urgentSent := 0
		for _, x := range s.sent() {
			if x == "urgent to ana" {
				urgentSent++
			}
		}
		if urgentSent != 1 {
			t.Fatalf("sent %q", s.sent())
		}
		urgent := 0
		for _, n := range s.notifications() {
			if n.Urgent {
				urgent++
			}
		}
		if urgent != 1 {
			t.Fatalf("%d urgent notifications", urgent)
		}

		// A fifth review, late on Monday afternoon: over the cap, so it waits.
		h.SetNow(uc09UTC("23", "15:30"))
		s.Chosen(5, "ana", "", nil)
		h.RunWorker()
		if n := len(s.sent()); n != 4 {
			t.Fatalf("sent %q", s.sent())
		}

		// Tuesday at 09:00 in Bern.
		h.SetNow(uc09UTC("24", "08:00"))
		s.Chosen(5, "ana", "", nil)
		h.RunWorker()
		if n := len(s.sent()); n != 5 {
			t.Fatalf("sent %q", s.sent())
		}
		tuesday := []string{}
		for _, n := range s.notifications() {
			if n.Day == "2026-11-24" {
				tuesday = append(tuesday, string(n.Step))
			}
		}
		if !reflect.DeepEqual(tuesday, []string{"assigned"}) {
			t.Fatalf("Tuesday %v", tuesday)
		}
	})

	t.Run("The ladder, working hours: nothing is sent outside the recipient's working hours, and with review windows only at a window, unless it is urgent", func(t *testing.T) {
		h, s := newUC09(t)
		ana := s.Ana
		// Monday at 18:30 in Bern.
		h.SetNow(uc09UTC("23", "17:30"))
		evening := s.Chosen(1, "ana", "", nil)
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{})
		// An urgent one goes out at once.
		s.Chosen(2, "ana", "", nil)
		second := s.openID("!2")
		s.Post("/api/app/merge-requests/"+second+"/urgent", map[string]any{"reason": "blocks_several"}).Status(t, 200)
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"urgent to ana"})

		// Tuesday at 09:00 in Bern, the start of Ana's day.
		h.SetNow(uc09UTC("24", "08:00"))
		s.Chosen(1, "ana", "", nil)
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"urgent to ana", "assigned to ana"})
		if evening == "" {
			t.Fatal("no MR id")
		}

		// With review windows at 11:00 and 15:00, a notification of 09:05 waits for 11:00.
		day := map[string]any{"from": "09:00", "to": "17:00"}
		pattern := map[string]any{"mon": day, "tue": day, "wed": day, "thu": day, "fri": day}
		ana.Put("/api/app/calendar/me/schedule", map[string]any{"pattern": pattern, "reviewWindows": []any{"11:00", "15:00"}}).Status(t, 200)
		h.Advance(5)
		s.Chosen(3, "ana", "", nil)
		h.RunWorker()
		if n := len(s.sent()); n != 2 {
			t.Fatalf("sent %q", s.sent())
		}
		h.SetNow(uc09UTC("24", "10:00"))
		s.Chosen(3, "ana", "", nil)
		h.RunWorker()
		if n := len(s.sent()); n != 3 {
			t.Fatalf("sent %q", s.sent())
		}
	})

	t.Run("The job queue: a reminder taken by two runs at the same moment is sent once", func(t *testing.T) {
		h, s := newUC09(t)
		push := testkit.NewChannel(true)
		h.Deps.Channels = []app.NotificationChannel{push}
		s.Chosen(1, "ana", "", nil)
		var wg sync.WaitGroup
		errs := make([]error, 2)
		for i := range errs {
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				_, errs[i] = app.RunWorker(context.Background(), h.Deps)
			}(i)
		}
		wg.Wait()
		for _, err := range errs {
			if err != nil {
				t.Fatalf("worker: %v", err)
			}
		}
		h.RunWorker()
		uc09Expect(t, s.sent(), []string{"assigned to ana"})
		if n := len(push.Messages()); n != 1 {
			t.Fatalf("%d messages", n)
		}
	})

	t.Run("The job queue: reminders that came due while the worker did not run are sent once, and only the latest for a person and MR", func(t *testing.T) {
		h, s := newUC09(t)
		id := s.Chosen(1, "ana", "", nil)
		// No run of the worker until Tuesday morning: the assignment and the missed target are both due.
		h.SetNow(uc09UTC("24", "08:30"))
		s.Chosen(1, "ana", "", nil)
		h.RunWorker()
		h.RunWorker()
		told := s.sent()
		sort.Strings(told)
		uc09Expect(t, told, []string{"reassign_offer to teo", "target_missed to ana"})
		if got := s.reminderStatus(id, "assigned"); got != "superseded" {
			t.Fatalf("assigned %v", got)
		}
	})

	t.Run("Constitution, rule 3: another team sees nothing of this team's reminders on its own MRs", func(t *testing.T) {
		h, s := newUC09(t)
		id := s.Chosen(1, "ana", "", nil)
		h.RunWorker()
		other := h.CreateTeam(testkit.TeamOpts{Name: "Other", FirstName: "Zoe", LastName: "Other"})
		other.Get("/api/app/merge-requests/"+id).Status(t, 404)
		if got := testkit.Summary(s.Card(id, s.Client))["reminderHeld"]; got != false {
			t.Fatalf("reminderHeld %v", got)
		}
	})
}
