package httpapi

// The app API's review routes: Home, the queue, the author's list, an MR and its actions, the
// changes poll, Needs attention, review plans and the general sparring partner. Legacy
// http/app/routes.ts, the sections "MRs and home" and "review plans".

import (
	"context"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"balto/internal/app"
	"balto/internal/contract"
	"balto/internal/domain/core"
	"balto/internal/domain/timeline"
	"balto/internal/platform"
)

// notFound is the same answer whether the thing does not exist or belongs to another team.
func notFound() *core.Refused {
	return core.Refuse(http.StatusNotFound, "not_found", "You do not have access to this.")
}

// viewContext is what the views read for a member: their team, the calendar and the agreement.
func (s *Server) viewContext(ctx context.Context, member *core.MemberDoc) (*app.ViewContext, error) {
	d := s.d
	members, err := app.TeamMembers(ctx, d, member.TeamID)
	if err != nil {
		return nil, err
	}
	projects, err := app.TeamProjects(ctx, d, member.TeamID)
	if err != nil {
		return nil, err
	}
	agreements, err := app.PublishedAgreements(ctx, d, member.TeamID)
	if err != nil {
		return nil, err
	}
	checking, err := app.MergeRequestsBeingChecked(ctx, d, member.TeamID)
	if err != nil {
		return nil, err
	}
	calendar, err := app.LoadCalendar(ctx, d, member.TeamID, members)
	if err != nil {
		return nil, err
	}
	now := d.Now()
	// The member as stored now: an allocation or a calendar change counts at once.
	viewer := member
	for i := range members {
		if members[i].ID == member.ID {
			viewer = &members[i]
			break
		}
	}
	return &app.ViewContext{
		Now: now, Members: members, Projects: projects, Hours: app.HoursLookup(calendar), Agreements: agreements, ViewerID: member.ID,
		Viewer: &app.ViewerFacts{
			ProjectIDs:    viewer.ProjectIDs,
			Off:           app.ReviewAvailabilityOf(viewer, calendar, now).OffUntil != nil,
			ReviewWindows: len(viewer.ReviewWindows) > 0,
		},
		Checking: checking,
	}, nil
}

// projectFilter is the "projects" query parameter: the ids of known projects. ok false: no filter.
func projectFilter(r *http.Request, known []core.ProjectDoc) (ids []string, ok bool) {
	raw := r.URL.Query().Get("projects")
	if raw == "" {
		return nil, false
	}
	ids = []string{}
	for _, id := range strings.Split(raw, ",") {
		for _, p := range known {
			if p.ID == id {
				ids = append(ids, id)
				break
			}
		}
	}
	return ids, true
}

func inFilter(ids []string, filtered bool, id string) bool {
	if !filtered {
		return true
	}
	for _, x := range ids {
		if x == id {
			return true
		}
	}
	return false
}

func (s *Server) openMergeRequests(ctx context.Context, teamID string) ([]core.MergeRequestDoc, error) {
	return app.TeamOpenMergeRequests(ctx, s.d, teamID)
}

func (s *Server) teamVersion(ctx context.Context, teamID string) (int, *core.TeamDoc, error) {
	return app.TeamVersion(ctx, s.d, teamID)
}

// mergeRequestFor is the MR card for a member of its team.
func (s *Server) mergeRequestFor(ctx context.Context, member *core.MemberDoc, id string) (*app.MergeRequestView, error) {
	mr, err := app.GetMergeRequest(ctx, s.d, id)
	if err != nil {
		return nil, err
	}
	if mr == nil || mr.TeamID != member.TeamID || mr.State == nil {
		return nil, notFound()
	}
	vc, err := s.viewContext(ctx, member)
	if err != nil {
		return nil, err
	}
	plans, err := app.LoadPlanData(ctx, s.d, member.TeamID)
	if err != nil {
		return nil, err
	}
	view := app.MakeMrDetail(mr, vc, app.PlanOnCard(mr, plans, member.ID))
	return &view, nil
}

func heldOr(row app.MrSummary, fallback int) int {
	if row.HeldWorkingMinutes == nil {
		return fallback
	}
	return *row.HeldWorkingMinutes
}

func leftOf(row app.MrSummary) float64 {
	if row.ResponseMinutesLeft == nil {
		return math.Inf(1)
	}
	return float64(*row.ResponseMinutesLeft)
}

func holdsAsReviewer(mr *core.MergeRequestDoc, memberID string) bool {
	if mr.Holder == nil || mr.Holder.Kind != timeline.HolderReviewers {
		return false
	}
	for _, p := range mr.Holder.People {
		if p.MemberID != nil && *p.MemberID == memberID {
			return true
		}
	}
	return false
}

func stateIs(mr *core.MergeRequestDoc, state timeline.MrState) bool {
	return mr.State != nil && *mr.State == state
}

type mrRow struct {
	mr  *core.MergeRequestDoc
	row app.MrSummary
}

type homeAnswer struct {
	Version     int             `json:"version"`
	GeneratedAt string          `json:"generatedAt"`
	Open        []app.MrSummary `json:"open"`
	Drafts      []app.MrSummary `json:"drafts"`
	Counts      struct {
		Open  int `json:"open"`
		Stale int `json:"stale"`
	} `json:"counts"`
	Setup struct {
		HasGitlabURL bool `json:"hasGitlabUrl"`
		HasProject   bool `json:"hasProject"`
		HasToken     bool `json:"hasToken"`
	} `json:"setup"`
}

type queueAnswer struct {
	Version       int             `json:"version"`
	GeneratedAt   string          `json:"generatedAt"`
	Waiting       []app.MrSummary `json:"waiting"`
	Snoozed       []app.MrSummary `json:"snoozed"`
	NeedsReviewer []app.MrSummary `json:"needsReviewer"`
	PastTarget    []app.MrSummary `json:"pastTarget"`
}

type mineAnswer struct {
	Version         int             `json:"version"`
	GeneratedAt     string          `json:"generatedAt"`
	YourMove        []app.MrSummary `json:"yourMove"`
	WaitingOnOthers []app.MrSummary `json:"waitingOnOthers"`
	Drafts          []app.MrSummary `json:"drafts"`
}

type memberProblemRow struct {
	MemberID string              `json:"memberId"`
	Name     string              `json:"name"`
	Problems []app.MemberProblem `json:"problems"`
}

type readerReportRow struct {
	GitlabVersion *string `json:"gitlabVersion"`
	ReaderVersion string  `json:"readerVersion"`
	Detail        string  `json:"detail"`
	ReportedAt    string  `json:"reportedAt"`
}

type attentionAnswer struct {
	NeedsOwner         []app.MrSummary    `json:"needsOwner"`
	NobodyEligible     []app.MrSummary    `json:"nobodyEligible"`
	HandedOffTwice     []app.MrSummary    `json:"handedOffTwice"`
	AuthorsOutsideTeam []app.MrSummary    `json:"authorsOutsideTeam"`
	MemberProblems     []memberProblemRow `json:"memberProblems"`
	ReaderReports      []readerReportRow  `json:"readerReports"`
	JoinRequests       int                `json:"joinRequests"`
	NobodyToReview     []app.ThinCover    `json:"nobodyToReview"`
}

type mergedRow struct {
	ID        string   `json:"id"`
	Reference string   `json:"reference"`
	Title     string   `json:"title"`
	WebURL    string   `json:"webUrl"`
	State     string   `json:"state"`
	MergedAt  *string  `json:"mergedAt"`
	Reviewers []string `json:"reviewers"`
}

type planDetailAnswer struct {
	Plan   app.PlanView    `json:"plan"`
	Open   []app.MrSummary `json:"open"`
	Merged []mergedRow     `json:"merged"`
}

func (s *Server) registerReviewRoutes() {
	d := s.d

	// ------------------------------------------------------------ MRs and home
	s.handle("GET /api/app/home", func(w http.ResponseWriter, r *http.Request) (any, error) {
		ctx := r.Context()
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		vc, err := s.viewContext(ctx, member)
		if err != nil {
			return nil, err
		}
		version, team, err := s.teamVersion(ctx, member.TeamID)
		if err != nil {
			return nil, err
		}
		mrs, err := s.openMergeRequests(ctx, member.TeamID)
		if err != nil {
			return nil, err
		}
		tokens, err := app.MemberAPITokens(ctx, d, member.ID)
		if err != nil {
			return nil, err
		}
		only, filtered := projectFilter(r, vc.Projects)
		shown := []app.MrSummary{}
		for i := range mrs {
			if mrs[i].State != nil && inFilter(only, filtered, mrs[i].ProjectID) {
				shown = append(shown, app.MakeMrSummary(&mrs[i], vc))
			}
		}
		// Longest held first: that is where the waiting is.
		sort.SliceStable(shown, func(i, j int) bool { return heldOr(shown[i], -1) > heldOr(shown[j], -1) })
		now := d.NowISO()
		answer := homeAnswer{Version: version, GeneratedAt: now, Open: []app.MrSummary{}, Drafts: []app.MrSummary{}}
		for _, mr := range shown {
			if mr.State == timeline.StateDraft {
				answer.Drafts = append(answer.Drafts, mr)
			} else {
				answer.Open = append(answer.Open, mr)
			}
			if mr.Stale {
				answer.Counts.Stale++
			}
		}
		answer.Counts.Open = len(shown)
		answer.Setup.HasGitlabURL = team != nil && team.GitlabURL != nil && *team.GitlabURL != ""
		for _, p := range vc.Projects {
			if p.ArchivedAt == nil {
				answer.Setup.HasProject = true
			}
		}
		for _, t := range tokens {
			if t.RevokedAt == nil && t.ExpiresAt > now {
				answer.Setup.HasToken = true
			}
		}
		return answer, nil
	})

	// UC-06: the reviewer's queue, and the two lists of the team that anyone can take from.
	s.handle("GET /api/app/queue", func(w http.ResponseWriter, r *http.Request) (any, error) {
		ctx := r.Context()
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		vc, err := s.viewContext(ctx, member)
		if err != nil {
			return nil, err
		}
		version, _, err := s.teamVersion(ctx, member.TeamID)
		if err != nil {
			return nil, err
		}
		mrs, err := s.openMergeRequests(ctx, member.TeamID)
		if err != nil {
			return nil, err
		}
		only, filtered := projectFilter(r, vc.Projects)
		since := func(mr *core.MergeRequestDoc) string {
			if len(mr.Timeline) == 0 {
				return ""
			}
			return mr.Timeline[len(mr.Timeline)-1].StartedAt
		}
		kept := []*core.MergeRequestDoc{}
		for i := range mrs {
			if mrs[i].State != nil && inFilter(only, filtered, mrs[i].ProjectID) {
				kept = append(kept, &mrs[i])
			}
		}
		sort.SliceStable(kept, func(i, j int) bool {
			a, b := since(kept[i]), since(kept[j])
			if a != b {
				return a < b
			}
			return kept[i].GitlabIid < kept[j].GitlabIid
		})
		rows := []mrRow{}
		for _, mr := range kept {
			rows = append(rows, mrRow{mr: mr, row: app.MakeMrSummary(mr, vc)})
		}
		mine := func(mr *core.MergeRequestDoc) bool { return holdsAsReviewer(mr, member.ID) }
		byLeft := func(list []app.MrSummary) []app.MrSummary {
			sort.SliceStable(list, func(i, j int) bool { return leftOf(list[i]) < leftOf(list[j]) })
			return list
		}
		answer := queueAnswer{Version: version, GeneratedAt: nowISO(vc), Waiting: []app.MrSummary{}, Snoozed: []app.MrSummary{}, NeedsReviewer: []app.MrSummary{}, PastTarget: []app.MrSummary{}}
		for _, x := range rows {
			waiting := stateIs(x.mr, timeline.StateWaitingForReview)
			switch {
			// Step 1: least time left on the response target first.
			case waiting && mine(x.mr) && x.row.SnoozedUntil == nil:
				answer.Waiting = append(answer.Waiting, x.row)
			// UC-07 A2: hidden by the member until their next review window. The clock runs on.
			case waiting && mine(x.mr) && x.row.SnoozedUntil != nil:
				answer.Snoozed = append(answer.Snoozed, x.row)
			}
			// A4: no named reviewer, in the member's projects, longest unowned first.
			if stateIs(x.mr, timeline.StateNeedsReviewer) && vc.Viewer != nil && containsString(vc.Viewer.ProjectIDs, x.mr.ProjectID) {
				answer.NeedsReviewer = append(answer.NeedsReviewer, x.row)
			}
			// A5: the reviewer missed the target, oldest first.
			if waiting && !mine(x.mr) && x.row.ResponseMinutesLeft != nil && *x.row.ResponseMinutesLeft < 0 {
				answer.PastTarget = append(answer.PastTarget, x.row)
			}
		}
		answer.Waiting = byLeft(answer.Waiting)
		answer.Snoozed = byLeft(answer.Snoozed)
		return answer, nil
	})

	// UC-08 step 1: the MRs the member wrote or answers for, by whose move it is.
	s.handle("GET /api/app/mine", func(w http.ResponseWriter, r *http.Request) (any, error) {
		ctx := r.Context()
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		vc, err := s.viewContext(ctx, member)
		if err != nil {
			return nil, err
		}
		version, _, err := s.teamVersion(ctx, member.TeamID)
		if err != nil {
			return nil, err
		}
		mrs, err := s.openMergeRequests(ctx, member.TeamID)
		if err != nil {
			return nil, err
		}
		only, filtered := projectFilter(r, vc.Projects)
		rows := []mrRow{}
		for i := range mrs {
			mr := &mrs[i]
			if mr.State != nil && mr.Accountable != nil && mr.Accountable.MemberID != nil && *mr.Accountable.MemberID == member.ID && inFilter(only, filtered, mr.ProjectID) {
				rows = append(rows, mrRow{mr: mr, row: app.MakeMrSummary(mr, vc)})
			}
		}
		yours := func(mr *core.MergeRequestDoc) bool {
			return mr.Holder != nil && mr.Holder.Kind == timeline.HolderAuthor
		}
		answer := mineAnswer{Version: version, GeneratedAt: nowISO(vc), YourMove: []app.MrSummary{}, WaitingOnOthers: []app.MrSummary{}, Drafts: []app.MrSummary{}}
		drafts := []mrRow{}
		for _, x := range rows {
			switch {
			case x.mr.Draft:
				drafts = append(drafts, x)
			case yours(x.mr):
				answer.YourMove = append(answer.YourMove, x.row)
			default:
				answer.WaitingOnOthers = append(answer.WaitingOnOthers, x.row)
			}
		}
		sort.SliceStable(answer.YourMove, func(i, j int) bool { return heldOr(answer.YourMove[i], -1) > heldOr(answer.YourMove[j], -1) })
		// Past target first, then least time left; an MR without a response clock comes last.
		sort.SliceStable(answer.WaitingOnOthers, func(i, j int) bool {
			a, b := answer.WaitingOnOthers[i], answer.WaitingOnOthers[j]
			if la, lb := leftOf(a), leftOf(b); la != lb {
				return la < lb
			}
			return heldOr(a, -1) > heldOr(b, -1)
		})
		sort.SliceStable(drafts, func(i, j int) bool { return drafts[i].mr.GitlabUpdatedAt > drafts[j].mr.GitlabUpdatedAt })
		for _, x := range drafts {
			answer.Drafts = append(answer.Drafts, x.row)
		}
		return answer, nil
	})

	s.handle("GET /api/app/merge-requests/{id}", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		return s.mergeRequestFor(r.Context(), member, r.PathValue("id"))
	})

	// UC-26: an MR added by its link, and its steps recorded by hand.
	s.handle("POST /api/app/merge-requests", func(w http.ResponseWriter, r *http.Request) (any, error) {
		body, err := parse[app.AddInput](w, r, "MrByHand")
		if err != nil {
			return nil, err
		}
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		id, created, err := app.AddByHand(r.Context(), d, member, body)
		if err != nil {
			return nil, err
		}
		view, err := s.mergeRequestFor(r.Context(), member, id)
		if err != nil {
			return nil, err
		}
		return map[string]any{"created": created, "mergeRequest": view}, nil
	})

	s.handle("POST /api/app/merge-requests/{id}/steps", func(w http.ResponseWriter, r *http.Request) (any, error) {
		body, err := parse[app.StepInput](w, r, "MrStep")
		if err != nil {
			return nil, err
		}
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		if err := app.RecordStep(r.Context(), d, member, r.PathValue("id"), body); err != nil {
			return nil, err
		}
		return s.mergeRequestFor(r.Context(), member, r.PathValue("id"))
	})

	// An action on an MR whose answer is the MR card.
	action := func(pattern, schema string, do func(ctx context.Context, member *core.MemberDoc, id string, body []byte) error) {
		s.handle(pattern, func(w http.ResponseWriter, r *http.Request) (any, error) {
			// The body is checked before the caller, as the legacy parseBody did.
			var raw []byte
			if schema != "" {
				var err error
				if raw, err = readBody(w, r); err != nil {
					return nil, err
				}
				if _, err := contract.Parse[map[string]any](schema, raw); err != nil {
					return nil, err
				}
			}
			member, err := s.member(r)
			if err != nil {
				return nil, err
			}
			id := r.PathValue("id")
			if err := do(r.Context(), member, id, raw); err != nil {
				return nil, err
			}
			return s.mergeRequestFor(r.Context(), member, id)
		})
	}

	// UC-06 A4, A5: "Take it".
	action("POST /api/app/merge-requests/{id}/take", "", func(ctx context.Context, member *core.MemberDoc, id string, _ []byte) error {
		return app.TakeOver(ctx, d, member, id)
	})

	// UC-08, UC-10: what the author's sheets offer, and the four actions.
	s.handle("GET /api/app/merge-requests/{id}/author-options", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		return app.AuthorOptionsFor(r.Context(), d, member, r.PathValue("id"))
	})

	action("POST /api/app/merge-requests/{id}/nudge", "", func(ctx context.Context, member *core.MemberDoc, id string, _ []byte) error {
		return app.Nudge(ctx, d, member, id)
	})

	action("POST /api/app/merge-requests/{id}/reassign", "ReassignInput", func(ctx context.Context, member *core.MemberDoc, id string, raw []byte) error {
		body, err := parseRaw[struct {
			To string `json:"to"`
		}]("ReassignInput", raw)
		if err != nil {
			return err
		}
		return app.Reassign(ctx, d, member, id, body.To)
	})

	action("POST /api/app/merge-requests/{id}/urgent", "UrgentInput", func(ctx context.Context, member *core.MemberDoc, id string, raw []byte) error {
		body, err := parseRaw[struct {
			Reason timeline.UrgentReason `json:"reason"`
		}]("UrgentInput", raw)
		if err != nil {
			return err
		}
		return app.MarkUrgent(ctx, d, member, id, body.Reason)
	})

	action("POST /api/app/merge-requests/{id}/hand-back", "HandBackInput", func(ctx context.Context, member *core.MemberDoc, id string, raw []byte) error {
		body, err := parseRaw[struct {
			To *string `json:"to"`
		}]("HandBackInput", raw)
		if err != nil {
			return err
		}
		return app.HandBack(ctx, d, member, id, body.To)
	})

	// UC-07: what the reviewer's sheets offer, and the three answers.
	s.handle("GET /api/app/merge-requests/{id}/review-options", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		return app.ReviewOptionsFor(r.Context(), d, member, r.PathValue("id"))
	})

	action("POST /api/app/merge-requests/{id}/commit", "CommitInput", func(ctx context.Context, member *core.MemberDoc, id string, raw []byte) error {
		body, err := parseRaw[struct {
			Choice string `json:"choice"`
		}]("CommitInput", raw)
		if err != nil {
			return err
		}
		return app.CommitTo(ctx, d, member, id, body.Choice)
	})

	action("POST /api/app/merge-requests/{id}/hand-off", "HandOffInput", func(ctx context.Context, member *core.MemberDoc, id string, raw []byte) error {
		body, err := parseRaw[app.HandOffInput]("HandOffInput", raw)
		if err != nil {
			return err
		}
		if err := app.HandOff(ctx, d, member, id, body); err != nil {
			return err
		}
		return app.RetryNaming(ctx, d, member.TeamID) // E1: an MR returned to "Needs reviewer" is tried at the next run
	})

	action("POST /api/app/merge-requests/{id}/snooze", "", func(ctx context.Context, member *core.MemberDoc, id string, _ []byte) error {
		return app.Snooze(ctx, d, member, id)
	})

	// UC-06 E3 "I reviewed it" and UC-04 E3 "Check now": ask the extensions to look at the MR again.
	action("POST /api/app/merge-requests/{id}/fresh-look", "", func(ctx context.Context, member *core.MemberDoc, id string, _ []byte) error {
		before, err := s.mergeRequestFor(ctx, member, id)
		if err != nil {
			return err
		}
		allowed := before.Summary.AllowedActions
		if !containsString(allowed, "i_reviewed_it") && !containsString(allowed, "check_now") {
			return core.Refuse(http.StatusConflict, "not_allowed", "Balto saw this merge request less than 30 minutes ago, and you are not its reviewer.")
		}
		mr, err := app.GetMergeRequest(ctx, d, id)
		if err != nil {
			return err
		}
		if mr != nil {
			if err := app.AskFreshLook(ctx, d, mr, "member_asked"); err != nil {
				return err
			}
		}
		return app.TouchTeam(ctx, d, member.TeamID)
	})

	s.handle("GET /api/app/changes", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		version, _, err := s.teamVersion(r.Context(), member.TeamID)
		if err != nil {
			return nil, err
		}
		changed := true
		raw := r.URL.Query().Get("since")
		if !r.URL.Query().Has("since") {
			raw = "-1"
		}
		if since, perr := strconv.ParseFloat(strings.TrimSpace(raw), 64); perr == nil || strings.TrimSpace(raw) == "" {
			if strings.TrimSpace(raw) == "" {
				since = 0 // Number("") is 0
			}
			changed = float64(version) != since
		}
		return map[string]any{"version": version, "changed": changed}, nil
	})

	s.handle("GET /api/app/attention", func(w http.ResponseWriter, r *http.Request) (any, error) {
		ctx := r.Context()
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		vc, err := s.viewContext(ctx, member)
		if err != nil {
			return nil, err
		}
		open, err := s.openMergeRequests(ctx, member.TeamID)
		if err != nil {
			return nil, err
		}
		reports, err := app.TeamReaderReports(ctx, d, member.TeamID)
		if err != nil {
			return nil, err
		}
		calendar, err := app.LoadCalendar(ctx, d, member.TeamID, vc.Members)
		if err != nil {
			return nil, err
		}
		answer := attentionAnswer{NeedsOwner: []app.MrSummary{}, NobodyEligible: []app.MrSummary{}, HandedOffTwice: []app.MrSummary{}, AuthorsOutsideTeam: []app.MrSummary{},
			MemberProblems: []memberProblemRow{}, ReaderReports: []readerReportRow{}}
		for i := range open {
			mr := &open[i]
			if mr.State == nil {
				continue
			}
			row := app.MakeMrSummary(mr, vc)
			if mr.NeedsOwner {
				answer.NeedsOwner = append(answer.NeedsOwner, row)
			}
			if row.NobodyEligible != nil {
				answer.NobodyEligible = append(answer.NobodyEligible, row)
			}
			// UC-07 E2: handed off twice and still waiting. Balto stopped reassigning.
			if stateIs(mr, timeline.StateWaitingForReview) && core.ReassigningStopped(mr) {
				answer.HandedOffTwice = append(answer.HandedOffTwice, row)
			}
			if mr.AuthorOutsideTeam && !mr.NeedsOwner {
				answer.AuthorsOutsideTeam = append(answer.AuthorsOutsideTeam, row)
			}
		}
		for i := range vc.Members {
			view := app.MemberView(&vc.Members[i], vc.Now, true)
			if len(view.Problems) > 0 {
				answer.MemberProblems = append(answer.MemberProblems, memberProblemRow{MemberID: view.ID, Name: view.FirstName + " " + view.LastName, Problems: view.Problems})
			}
		}
		for _, rr := range reports {
			answer.ReaderReports = append(answer.ReaderReports, readerReportRow{GitlabVersion: rr.GitlabVersion, ReaderVersion: rr.ReaderVersion, Detail: rr.Detail, ReportedAt: rr.ReportedAt})
		}
		// Joining needs no approval any more (access model): nobody waits.
		answer.JoinRequests = 0
		answer.NobodyToReview = app.NobodyToReview(calendar, vc.Projects, vc.Now)
		if answer.NobodyToReview == nil {
			answer.NobodyToReview = []app.ThinCover{}
		}
		return answer, nil
	})

	// ------------------------------------------------------------ review plans
	planDetail := func(ctx context.Context, member *core.MemberDoc, id string) (*planDetailAnswer, error) {
		data, err := app.LoadPlanData(ctx, d, member.TeamID)
		if err != nil {
			return nil, err
		}
		vc, err := s.viewContext(ctx, member)
		if err != nil {
			return nil, err
		}
		var plan *core.ReviewPlanDoc
		for i := range data.Plans {
			if data.Plans[i].ID == id {
				plan = &data.Plans[i]
				break
			}
		}
		if plan == nil {
			return nil, notFound()
		}
		open, closed, err := app.MergeRequestsOfPlan(ctx, d, plan, data)
		if err != nil {
			return nil, err
		}
		answer := &planDetailAnswer{Plan: app.MakePlanView(plan, data, member), Open: []app.MrSummary{}, Merged: []mergedRow{}}
		for i := range open {
			answer.Open = append(answer.Open, app.MakeMrSummary(&open[i], vc))
		}
		// Who reviewed each MR, never how long anyone took.
		for _, mr := range closed {
			state := "closed"
			if mr.State != nil {
				state = string(*mr.State)
			}
			reviewers := []string{}
			for _, p := range mr.Reviewers {
				reviewers = append(reviewers, p.Name)
			}
			answer.Merged = append(answer.Merged, mergedRow{ID: mr.ID, Reference: "!" + strconv.Itoa(mr.GitlabIid), Title: mr.Title, WebURL: mr.WebURL, State: state, MergedAt: mr.MergedAt, Reviewers: reviewers})
		}
		return answer, nil
	}

	s.handle("GET /api/app/review-plans", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		data, err := app.LoadPlanData(r.Context(), d, member.TeamID)
		if err != nil {
			return nil, err
		}
		return map[string]any{"plans": app.PlansOf(data, member), "generalRequests": app.MakeGeneralPartnerView(data, member).Requests}, nil
	})

	s.handle("POST /api/app/review-plans", func(w http.ResponseWriter, r *http.Request) (any, error) {
		body, err := parse[app.PlanInput](w, r, "ReviewPlanInput")
		if err != nil {
			return nil, err
		}
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		ctx := r.Context()
		created, id, err := app.CreatePlan(ctx, d, member, body)
		if err != nil {
			return nil, err
		}
		if created {
			if err := app.RetryNaming(ctx, d, member.TeamID); err != nil {
				return nil, err
			}
			if err := app.NameChosenNow(ctx, d, member.TeamID); err != nil { // UC-25 step 5
				return nil, err
			}
		}
		detail, err := planDetail(ctx, member, id)
		if err != nil {
			return nil, err
		}
		return map[string]any{"created": created, "plan": detail}, nil
	})

	s.handle("GET /api/app/review-plans/candidates", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		data, err := app.LoadPlanData(r.Context(), d, member.TeamID)
		if err != nil {
			return nil, err
		}
		projectID := r.URL.Query().Get("projectId")
		known := false
		for _, p := range data.Projects {
			if p.ID == projectID {
				known = true
			}
		}
		if !known {
			return nil, core.Refuse(http.StatusBadRequest, "unknown_project", "This project does not belong to your team.").WithField("projectId")
		}
		limit := core.DefaultAgreement.SparringTicketLimit
		if len(data.Agreements) > 0 {
			limit = data.Agreements[0].Values.SparringTicketLimit
		}
		return map[string]any{"limit": limit, "candidates": app.PartnerCandidates(data, member.ID, projectID, nil)}, nil
	})

	s.handle("GET /api/app/review-plans/{id}", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		if _, err := app.FindPlan(r.Context(), d, member, r.PathValue("id")); err != nil {
			return nil, err
		}
		return planDetail(r.Context(), member, r.PathValue("id"))
	})

	// A change to a plan may make an MR that found nobody nameable (UC-05 E1), so those are tried again.
	planChanged := func(ctx context.Context, member *core.MemberDoc, id string) (any, error) {
		if err := app.RetryNaming(ctx, d, member.TeamID); err != nil {
			return nil, err
		}
		if err := app.NameChosenNow(ctx, d, member.TeamID); err != nil { // UC-25 step 5
			return nil, err
		}
		return planDetail(ctx, member, id)
	}

	s.handle("PUT /api/app/review-plans/{id}", func(w http.ResponseWriter, r *http.Request) (any, error) {
		body, err := parse[app.PlanChange](w, r, "ReviewPlanChange")
		if err != nil {
			return nil, err
		}
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		if err := app.ChangePlan(r.Context(), d, member, r.PathValue("id"), body); err != nil {
			return nil, err
		}
		return planChanged(r.Context(), member, r.PathValue("id"))
	})

	s.handle("POST /api/app/review-plans/{id}/answer", func(w http.ResponseWriter, r *http.Request) (any, error) {
		body, err := parse[struct {
			Accept bool `json:"accept"`
		}](w, r, "PlanAnswer")
		if err != nil {
			return nil, err
		}
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		if err := app.AnswerPlan(r.Context(), d, member, r.PathValue("id"), body.Accept); err != nil {
			return nil, err
		}
		return planChanged(r.Context(), member, r.PathValue("id"))
	})

	s.handle("POST /api/app/review-plans/{id}/end", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		if err := app.EndPlan(r.Context(), d, member, r.PathValue("id")); err != nil {
			return nil, err
		}
		return planChanged(r.Context(), member, r.PathValue("id"))
	})

	action("PUT /api/app/merge-requests/{id}/review-plan", "MrPlanInput", func(ctx context.Context, member *core.MemberDoc, id string, raw []byte) error {
		body, err := parseRaw[struct {
			PlanID *string `json:"planId"`
		}]("MrPlanInput", raw)
		if err != nil {
			return err
		}
		return app.AttachMergeRequest(ctx, d, member, id, body.PlanID)
	})

	generalPartner := func(ctx context.Context, member *core.MemberDoc) (any, error) {
		fresh, err := app.CurrentMember(ctx, d, member)
		if err != nil {
			return nil, err
		}
		data, err := app.LoadPlanData(ctx, d, member.TeamID)
		if err != nil {
			return nil, err
		}
		return app.MakeGeneralPartnerView(data, fresh), nil
	}

	s.handle("GET /api/app/general-partner", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		return generalPartner(r.Context(), member)
	})

	s.handle("PUT /api/app/general-partner", func(w http.ResponseWriter, r *http.Request) (any, error) {
		body, err := parse[app.GeneralPartnerInput](w, r, "GeneralPartnerInput")
		if err != nil {
			return nil, err
		}
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		if err := app.SetGeneralPartner(r.Context(), d, member, body); err != nil {
			return nil, err
		}
		return generalPartner(r.Context(), member)
	})

	s.handle("POST /api/app/general-partner/answer", func(w http.ResponseWriter, r *http.Request) (any, error) {
		body, err := parse[struct {
			MemberID string `json:"memberId"`
			Accept   bool   `json:"accept"`
		}](w, r, "GeneralPartnerAnswer")
		if err != nil {
			return nil, err
		}
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		if err := app.AnswerGeneralPartner(r.Context(), d, member, body.MemberID, body.Accept); err != nil {
			return nil, err
		}
		return generalPartner(r.Context(), member)
	})
}

// parseRaw validates an already read body against the named schema of the contract.
func parseRaw[T any](schema string, body []byte) (T, error) {
	return contract.Parse[T](schema, body)
}

func containsString(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

func nowISO(vc *app.ViewContext) string { return platform.ISO(vc.Now) }
