package app

// UC-26: an MR added by its link and its steps recorded by hand, for members without the extension.
// Every entry becomes an observation reported by the member, stored unchanged and attributed like an
// extension's (constitution article 11), so the timeline engine derives the MR the same way.
// Nothing entered here is sent to GitLab (article 4). Legacy intake/by_hand.ts.

import (
	"context"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"balto/internal/domain/core"
	"balto/internal/domain/timeline"
	"balto/internal/store"
)

// ByHandReader is the reader version of a hand entry.
const ByHandReader = "by-hand"

// HandStep is a step a member records by hand.
type HandStep string

const (
	StepMarkReady        HandStep = "mark_ready"
	StepMarkDraft        HandStep = "mark_draft"
	StepRequestReview    HandStep = "request_review"
	StepChangesRequested HandStep = "changes_requested"
	StepApproved         HandStep = "approved"
	StepHandBack         HandStep = "hand_back"
	StepMerged           HandStep = "merged"
	StepClosed           HandStep = "closed"
	StepReopened         HandStep = "reopened"
	StepSetTitle         HandStep = "set_title"
	StepSetJiraKey       HandStep = "set_jira_key"
)

// AddInput is the MrByHand schema.
type AddInput struct {
	URL      string  `json:"url"`
	Title    *string `json:"title"`
	JiraKey  *string `json:"jiraKey"`
	AuthorID *string `json:"authorId"`
	Draft    *bool   `json:"draft"`
}

// StepInput is the MrStep schema.
type StepInput struct {
	Step        HandStep `json:"step"`
	ReviewerIDs []string `json:"reviewerIds"`
	ReviewerID  *string  `json:"reviewerId"`
	Title       *string  `json:"title"`
	JiraKey     *string  `json:"jiraKey"`
}

// MemberUser is a member as GitLab would name them. A member whose GitLab username Balto does not
// know yet gets a name GitLab cannot produce, so that the timeline engine still recognises them (see process.go).
func MemberUser(member *core.MemberDoc) timeline.GitLabUserRef {
	username := HandUsername(member.ID)
	if member.GitlabUsername != nil {
		username = *member.GitlabUsername
	}
	return timeline.GitLabUserRef{Username: username, Name: fullName(member), IsBot: false}
}

// StepsAllowed are the steps the MR card offers for an MR entered by hand. The server decides; the app shows them.
func StepsAllowed(mr *core.MergeRequestDoc) []HandStep {
	if mr.EnteredBy == nil || *mr.EnteredBy == "" {
		return []HandStep{} // read by an extension, or never entered by hand (UC-26 A3, E5)
	}
	steps := []HandStep{StepSetTitle, StepSetJiraKey}
	if !mr.Open {
		if mr.State != nil && *mr.State == timeline.StateClosed {
			return append(steps, StepReopened)
		}
		return steps
	}
	if mr.Draft {
		return append(steps, StepMarkReady, StepClosed)
	}
	steps = append(steps, StepMarkDraft, StepRequestReview)
	if mr.State != nil && *mr.State == timeline.StateWaitingForReview {
		steps = append(steps, StepChangesRequested, StepApproved)
	}
	if mr.State != nil && *mr.State == timeline.StateWithAuthor {
		steps = append(steps, StepHandBack)
	}
	return append(steps, StepMerged, StepClosed)
}

func checkJiraKey(key *string) (*string, error) {
	if key == nil || strings.TrimSpace(*key) == "" {
		return nil, nil
	}
	upper := strings.ToUpper(strings.TrimSpace(*key))
	if !core.JiraKey.MatchString(upper) {
		return nil, core.Refuse(400, "invalid_jira_key", "A Jira key looks like PAY-123.").WithField("jiraKey") // UC-26 E6
	}
	return &upper, nil
}

var mrPathRe = regexp.MustCompile(`^(.+?)/-/merge_requests/([1-9][0-9]*)(?:/.*)?$`)

// ParsedMrURL is an MR address under the team's GitLab.
type ParsedMrURL struct {
	ProjectPath string
	Iid         int
	WebURL      string
}

// ParseMrURL is the project path and MR number of an MR address under the team's GitLab, or nil.
func ParseMrURL(gitlabURL, raw string) *ParsedMrURL {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return nil
	}
	scheme := strings.ToLower(u.Scheme)
	host := strings.ToLower(u.Hostname())
	if port := u.Port(); port != "" && !(scheme == "https" && port == "443") && !(scheme == "http" && port == "80") {
		host += ":" + port
	}
	clean := trailingSlash.ReplaceAllString(scheme+"://"+host+u.EscapedPath(), "")
	if !IsUnder(gitlabURL, clean) {
		return nil
	}
	rest := leadingSlashes.ReplaceAllString(clean[len(gitlabURL):], "")
	match := mrPathRe.FindStringSubmatch(rest)
	if match == nil {
		return nil
	}
	projectPath := NormaliseProjectPath(match[1])
	if projectPath == "" {
		return nil
	}
	iid, err := strconv.Atoi(match[2])
	if err != nil {
		return nil
	}
	return &ParsedMrURL{ProjectPath: projectPath, Iid: iid, WebURL: gitlabURL + "/" + projectPath + "/-/merge_requests/" + strconv.Itoa(iid)}
}

func activeTeammate(ctx context.Context, d *Deps, member *core.MemberDoc, id, field string) (*core.MemberDoc, error) {
	other, err := store.Get[core.MemberDoc](ctx, d.Store, core.CMembers, id)
	if err != nil {
		return nil, err
	}
	if other == nil || other.TeamID != member.TeamID || other.Status != core.MemberActive {
		return nil, core.Refuse(400, "unknown_member", "This person is not a member of the team.").WithField(field)
	}
	return other, nil
}

// storeByHand stores one hand entry; the intake rebuilds the MR at once, so the member's card is ready.
func storeByHand(ctx context.Context, d *Deps, member *core.MemberDoc, observation timeline.MrObservation) (string, error) {
	res, err := ReceiveObservations(ctx, d, Sender{Member: member, Source: core.SourceByHand}, Batch{Observations: []timeline.MrObservation{observation}})
	if err != nil {
		return "", err
	}
	if len(res.Results) == 0 || res.Results[0].Outcome == "refused" || res.Results[0].MergeRequestID == "" {
		reason := "Balto could not store this."
		if len(res.Results) > 0 && res.Results[0].Reason != "" {
			reason = res.Results[0].Reason
		}
		return "", core.Refuse(400, "refused", reason)
	}
	return res.Results[0].MergeRequestID, nil
}

// AddByHand is UC-26 steps 1 to 3. Returns the MR's id and whether it was added now (E3: it may exist already).
func AddByHand(ctx context.Context, d *Deps, member *core.MemberDoc, input AddInput) (string, bool, error) {
	team, err := store.Get[core.TeamDoc](ctx, d.Store, core.CTeams, member.TeamID)
	if err != nil {
		return "", false, err
	}
	if team == nil || team.GitlabURL == nil || *team.GitlabURL == "" {
		return "", false, core.Refuse(409, "no_gitlab_address", "Set the team's GitLab address first, in Team setup.")
	}
	gitlabURL := *team.GitlabURL
	parsed := ParseMrURL(gitlabURL, input.URL)
	if parsed == nil {
		// UC-26 E1
		return "", false, core.Refuse(400, "invalid_mr_address", "Paste the address of a merge request under "+gitlabURL+", for example "+gitlabURL+"/group/project/-/merge_requests/12.").WithField("url")
	}
	projects, err := store.Query[core.ProjectDoc](ctx, d.Store, core.CProjects, []store.Filter{store.F("teamId", store.Eq, member.TeamID)})
	if err != nil {
		return "", false, err
	}
	var project *core.ProjectDoc
	for i := range projects {
		if projects[i].ArchivedAt == nil && strings.EqualFold(projects[i].GitlabPath, parsed.ProjectPath) {
			project = &projects[i]
			break
		}
	}
	if project == nil {
		return "", false, core.Refuse(409, "project_not_tracked", "Balto does not track "+parsed.ProjectPath+" yet. Add the project first, under Projects.").WithField("url") // UC-26 E2
	}
	id := MergeRequestID(project.ID, parsed.Iid)
	existing, err := store.Get[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, id)
	if err != nil {
		return "", false, err
	}
	if existing != nil {
		return id, false, nil // UC-26 E3
	}
	jiraKey, err := checkJiraKey(input.JiraKey)
	if err != nil {
		return "", false, err
	}
	author := member // UC-26 step 1
	if input.AuthorID != nil && *input.AuthorID != "" {
		if author, err = activeTeammate(ctx, d, member, *input.AuthorID, "authorId"); err != nil {
			return "", false, err
		}
	}
	now := d.NowISO()
	user := MemberUser(author)
	draft := input.Draft != nil && *input.Draft
	title := ""
	if input.Title != nil {
		title = strings.TrimSpace(*input.Title)
	}
	if title == "" {
		title = project.Name + " !" + strconv.Itoa(parsed.Iid) // UC-26 A1
	}
	jiraKeys := []string{}
	if jiraKey != nil {
		jiraKeys = append(jiraKeys, *jiraKey)
	}
	activity := []timeline.ActivityEntry{}
	if !draft {
		activity = append(activity, timeline.ActivityEntry{Kind: timeline.ActivityMarkedReady, Actor: user, At: now})
	}
	observation := timeline.MrObservation{
		GitlabURL: gitlabURL, ProjectPath: project.GitlabPath, Iid: parsed.Iid,
		WebURL: gitlabURL + "/" + project.GitlabPath + "/-/merge_requests/" + strconv.Itoa(parsed.Iid),
		Title:  title, State: timeline.StatusOpened, Draft: draft, Author: user,
		Assignees: []timeline.GitLabUserRef{}, Reviewers: []timeline.ObservedReviewer{}, ApprovedBy: []timeline.GitLabUserRef{},
		Pipeline: timeline.PipelineNone, Labels: []string{}, JiraKeys: jiraKeys, HasEvidenceBlock: true,
		Activity: activity, GitlabUpdatedAt: now, Trigger: timeline.TriggerByHand, ReaderVersion: ByHandReader,
	}
	if _, err := storeByHand(ctx, d, member, observation); err != nil {
		return "", false, err
	}
	// UC-26 A3: a connected extension, if any, reads it and takes over.
	if _, err := WantFreshLook(ctx, d, FreshLookWanted{TeamID: member.TeamID, ProjectID: project.ID, MergeRequestID: id, WebURL: observation.WebURL, ProjectPath: project.GitlabPath, Iid: parsed.Iid, Reason: "member_asked"}); err != nil {
		return "", false, err
	}
	if err := Audit(ctx, d, AuditInput{TeamID: member.TeamID, Target: "mr:" + id, Action: "mr_added_by_hand", Cause: "member:" + member.ID, Detail: map[string]any{"webUrl": observation.WebURL}}); err != nil {
		return "", false, err
	}
	return id, true, nil
}

// latestByHand is the latest observation entered by hand: the base the next step changes.
func latestByHand(ctx context.Context, d *Deps, mr *core.MergeRequestDoc) (*timeline.MrObservation, error) {
	events, err := store.Query[core.RawEventDoc](ctx, d.Store, core.CRawEvents, []store.Filter{store.F("mergeRequestId", store.Eq, mr.ID)})
	if err != nil {
		return nil, err
	}
	var latest *core.RawEventDoc
	for i := range events {
		e := &events[i]
		if e.TeamID != mr.TeamID || e.Source != core.SourceByHand || e.Observation == nil {
			continue
		}
		if latest == nil || e.ReceivedAt > latest.ReceivedAt || (e.ReceivedAt == latest.ReceivedAt && e.Observation.GitlabUpdatedAt > latest.Observation.GitlabUpdatedAt) {
			latest = e
		}
	}
	if latest == nil {
		return nil, nil
	}
	return latest.Observation, nil
}

func stepNotPossible(message string) *core.Refused {
	return core.Refuse(409, "step_not_possible", message)
}

const readByExtension = "An extension reads this MR from GitLab. Change it in GitLab and it shows here within minutes."

// RecordStep is UC-26 steps 4 and 5: one step, recorded as a new observation by the member.
func RecordStep(ctx context.Context, d *Deps, member *core.MemberDoc, mergeRequestID string, input StepInput) error {
	mr, err := store.Get[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, mergeRequestID)
	if err != nil {
		return err
	}
	if mr == nil || mr.TeamID != member.TeamID || mr.State == nil {
		return core.Refuse(404, "not_found", "You do not have access to this.")
	}
	if mr.EnteredBy == nil || *mr.EnteredBy == "" {
		return stepNotPossible(readByExtension) // UC-26 E5
	}
	allowed := false
	for _, s := range StepsAllowed(mr) {
		allowed = allowed || s == input.Step
	}
	if !allowed {
		return stepNotPossible(stepRefusal(input.Step, mr)) // UC-26 E4
	}
	base, err := latestByHand(ctx, d, mr)
	if err != nil {
		return err
	}
	if base == nil {
		return stepNotPossible(readByExtension)
	}

	// Each step is strictly later than the one before, so that it is never taken for an earlier one.
	nowMs := d.Now().UnixMilli()
	if after := parseISO(base.GitlabUpdatedAt).UnixMilli() + 1; after > nowMs {
		nowMs = after
	}
	now := iso(time.UnixMilli(nowMs))
	me := MemberUser(member)
	next := *base
	next.Reviewers = append([]timeline.ObservedReviewer{}, base.Reviewers...)
	next.ApprovedBy = append([]timeline.GitLabUserRef{}, base.ApprovedBy...)
	next.Activity = append([]timeline.ActivityEntry{}, base.Activity...)
	next.GitlabUpdatedAt = now
	act := func(kind timeline.ActivityKind, actor timeline.GitLabUserRef) {
		next.Activity = append(next.Activity, timeline.ActivityEntry{Kind: kind, Actor: actor, At: now})
	}
	sameUser := func(a, b timeline.GitLabUserRef) bool { return strings.EqualFold(a.Username, b.Username) }
	reviewerIndex := func(user timeline.GitLabUserRef) int {
		for i := range next.Reviewers {
			if sameUser(next.Reviewers[i].User, user) {
				return i
			}
		}
		return -1
	}

	switch input.Step {
	case StepSetTitle:
		title := ""
		if input.Title != nil {
			title = strings.TrimSpace(*input.Title)
		}
		if title == "" {
			return core.Refuse(400, "title_missing", "Enter a title.").WithField("title")
		}
		next.Title = title
	case StepSetJiraKey:
		key, err := checkJiraKey(input.JiraKey)
		if err != nil {
			return err
		}
		next.JiraKeys = []string{}
		if key != nil {
			next.JiraKeys = []string{*key}
		}
	case StepMarkReady:
		next.Draft = false
		act(timeline.ActivityMarkedReady, me)
	case StepMarkDraft:
		next.Draft = true
		act(timeline.ActivityMarkedDraft, me)
	case StepRequestReview:
		ids := []string{}
		for _, id := range input.ReviewerIDs {
			if !slices.Contains(ids, id) {
				ids = append(ids, id)
			}
		}
		if len(ids) == 0 {
			return core.Refuse(400, "no_reviewer", "Choose at least one reviewer.").WithField("reviewerIds") // E4
		}
		for _, id := range ids {
			reviewer, err := activeTeammate(ctx, d, member, id, "reviewerIds")
			if err != nil {
				return err
			}
			user := MemberUser(reviewer)
			if sameUser(user, base.Author) {
				return core.Refuse(400, "author_reviews", "The author cannot review their own MR.").WithField("reviewerIds")
			}
			if i := reviewerIndex(user); i >= 0 {
				next.Reviewers[i].State = timeline.ReviewUnreviewed
			} else {
				next.Reviewers = append(next.Reviewers, timeline.ObservedReviewer{User: user, State: timeline.ReviewUnreviewed})
			}
		}
		act(timeline.ActivityReviewRequested, me)
	case StepChangesRequested, StepApproved:
		// UC-26 A4: the recording member by default, or another member under review.
		reviewer := me
		if input.ReviewerID != nil && *input.ReviewerID != "" {
			other, err := activeTeammate(ctx, d, member, *input.ReviewerID, "reviewerId")
			if err != nil {
				return err
			}
			reviewer = MemberUser(other)
		}
		if sameUser(reviewer, base.Author) {
			return stepNotPossible("The author cannot review their own MR.")
		}
		i := reviewerIndex(reviewer)
		if i < 0 {
			return stepNotPossible(reviewer.Name + " is not a reviewer of this MR. Request their review first.")
		}
		if input.Step == StepApproved {
			next.Reviewers[i].State = timeline.ReviewApproved
			approved := false
			for _, u := range next.ApprovedBy {
				approved = approved || sameUser(u, reviewer)
			}
			if !approved {
				next.ApprovedBy = append(next.ApprovedBy, reviewer)
			}
			act(timeline.ActivityApproved, reviewer)
		} else {
			next.Reviewers[i].State = timeline.ReviewRequestedChanges
			act(timeline.ActivityChangesRequested, reviewer)
		}
	case StepHandBack:
		// The author pushed changes and asks again: those who asked for changes review once more.
		act(timeline.ActivityPushed, base.Author)
		for i := range next.Reviewers {
			if next.Reviewers[i].State == timeline.ReviewRequestedChanges {
				next.Reviewers[i].State = timeline.ReviewUnreviewed
			}
		}
		act(timeline.ActivityReviewRequested, me)
	case StepMerged:
		next.State = timeline.StatusMerged
		act(timeline.ActivityMerged, me)
	case StepClosed:
		next.State = timeline.StatusClosed
		act(timeline.ActivityClosed, me)
	case StepReopened:
		next.State = timeline.StatusOpened
		act(timeline.ActivityReopened, me)
	}
	_, err = storeByHand(ctx, d, member, next)
	return err
}

func stepRefusal(step HandStep, mr *core.MergeRequestDoc) string {
	if !mr.Open {
		if mr.State != nil && *mr.State == timeline.StateMerged {
			return "This MR is merged."
		}
		return "This MR is closed. Reopen it first."
	}
	if mr.Draft {
		return "This MR is a draft. Mark it as ready first."
	}
	switch step {
	case StepApproved, StepChangesRequested:
		return "Nobody is reviewing this MR. Request a review first."
	case StepHandBack:
		return "No reviewer asked for changes."
	case StepReopened:
		return "This MR is open."
	}
	return "This step does not fit the MR now."
}
