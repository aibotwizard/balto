package timeline

// The MR as the engine knows it at one moment, and how one step changes it. Pure.
//
// The engine never reads an observation as "the state now". It turns every event into steps,
// each with a time: GitLab's own time where the activity gives one, otherwise the time the
// observation was received. Applying the steps in time order gives the MR at any moment.

import (
	"sort"
	"strings"

	"balto/internal/domain/clock"
)

// stepContext is the fields of an observation for which GitLab records no time of change.
type stepContext struct {
	author           GitLabUserRef
	assignees        []GitLabUserRef
	pipeline         Pipeline
	hasConflicts     bool
	aiFindingsOpen   int
	hasEvidenceBlock bool
	// approvalsTotal is the approvals the project asks for in all: given plus still required. Nil when unknown.
	approvalsTotal *int
}

type mutationType string

const (
	mutContext       mutationType = "context"
	mutReviewers     mutationType = "reviewers"
	mutStatus        mutationType = "status"
	mutDraft         mutationType = "draft"
	mutActivity      mutationType = "activity"
	mutApproval      mutationType = "approval"
	mutReviewerState mutationType = "reviewer_state"
	mutAction        mutationType = "action"
)

// mutation is one step's change; the fields used depend on its type.
type mutation struct {
	typ     mutationType
	context stepContext     // context
	users   []GitLabUserRef // reviewers
	status  MrStatus        // status
	value   bool            // draft, approval
	kind    ActivityKind    // activity
	actor   GitLabUserRef   // activity
	user    GitLabUserRef   // approval, reviewer_state
	state   ReviewState     // reviewer_state
	action  BaltoAction     // action
}

type reviewInfo struct {
	state          ReviewState
	passedToAuthor bool
}

type approverEntry struct {
	user GitLabUserRef
	at   int64
}

// orderedMap keeps the insertion order of its keys, as a JavaScript Map.
type orderedMap[V any] struct {
	keys []string
	vals map[string]V
}

func newOrderedMap[V any]() *orderedMap[V] { return &orderedMap[V]{vals: map[string]V{}} }

func (m *orderedMap[V]) get(k string) (V, bool) { v, ok := m.vals[k]; return v, ok }
func (m *orderedMap[V]) has(k string) bool      { _, ok := m.vals[k]; return ok }
func (m *orderedMap[V]) size() int              { return len(m.keys) }

func (m *orderedMap[V]) set(k string, v V) {
	if _, ok := m.vals[k]; !ok {
		m.keys = append(m.keys, k)
	}
	m.vals[k] = v
}

func (m *orderedMap[V]) delete(k string) {
	if _, ok := m.vals[k]; !ok {
		return
	}
	delete(m.vals, k)
	for i, key := range m.keys {
		if key == k {
			m.keys = append(m.keys[:i:i], m.keys[i+1:]...)
			break
		}
	}
}

type response struct {
	at     int64
	person Person
}

type model struct {
	context stepContext
	status  MrStatus
	draft   bool
	// gitlabReviewers are the reviewers GitLab shows, in GitLab's order.
	gitlabReviewers []GitLabUserRef
	// review is by lower-case username.
	review *orderedMap[*reviewInfo]
	// approvers is by lower-case username: who approved, and when.
	approvers *orderedMap[approverEntry]
	// baltoReviewers are the members Balto named with assign_reviewer: one, or every sparring partner (UC-22 A9).
	baltoReviewers []string
	// baltoNamedLast: Balto named a reviewer after GitLab's reviewer field last changed: a take-over
	// (UC-06 A5). That naming stands until GitLab shows other reviewers (UC-05 E2).
	baltoNamedLast bool
	urgent         bool
	round          int
	// responses are every response of a named reviewer: a submitted review, a request for changes or an approval.
	responses   []response
	commitments []Commitment
	handOffs    []HandOff
}

type env struct {
	resolve         func(user GitLabUserRef) Person
	memberPerson    func(memberID string) Person
	lane            Lane
	aiChecksEnabled bool
}

func userKey(username string) string { return strings.ToLower(username) }

func newModel(context stepContext, status MrStatus, draft bool) *model {
	return &model{
		context:         context,
		status:          status,
		draft:           draft,
		gitlabReviewers: []GitLabUserRef{},
		review:          newOrderedMap[*reviewInfo](),
		approvers:       newOrderedMap[approverEntry](),
		baltoReviewers:  []string{},
		round:           1,
		responses:       []response{},
		commitments:     []Commitment{},
		handOffs:        []HandOff{},
	}
}

// accountableHuman is the author, or for a service account the first assignee who is a person.
func accountableHuman(m *model, e *env) *Person {
	if !m.context.author.IsBot {
		p := e.resolve(m.context.author)
		return &p
	}
	for _, a := range m.context.assignees {
		if !a.IsBot {
			p := e.resolve(a)
			return &p
		}
	}
	return nil
}

func individuals(users []GitLabUserRef) []string {
	out := []string{}
	for _, u := range users {
		if !u.IsBot {
			out = append(out, userKey(u.Username))
		}
	}
	sort.Strings(out)
	return out
}

// namedReviewers is whoever was named last. GitLab's individual reviewers win over a member
// Balto named before GitLab showed them (UC-05 E2); a service account, such as the AI reviewer,
// is not one. A member named in Balto after that, by a take-over, stands until GitLab's reviewer
// field changes again (UC-06 A5). With none in GitLab, it is the member Balto named.
func namedReviewers(m *model, e *env) []Person {
	fromGitLab := []Person{}
	for _, u := range m.gitlabReviewers {
		if !u.IsBot {
			fromGitLab = append(fromGitLab, e.resolve(u))
		}
	}
	fromBalto := []Person{}
	for _, id := range m.baltoReviewers {
		fromBalto = append(fromBalto, e.memberPerson(id))
	}
	if m.baltoNamedLast {
		return fromBalto // possibly nobody: the reviewer returned the MR (UC-07 E1)
	}
	if len(fromGitLab) > 0 {
		return fromGitLab
	}
	return fromBalto
}

func isNamed(m *model, e *env, username string) *Person {
	key := userKey(username)
	for _, p := range namedReviewers(m, e) {
		if userKey(p.GitlabUsername) == key {
			return &p
		}
	}
	return nil
}

func info(m *model, username string) *reviewInfo {
	key := userKey(username)
	entry, ok := m.review.get(key)
	if !ok {
		state := ReviewUnreviewed
		if m.approvers.has(key) {
			state = ReviewApproved
		}
		entry = &reviewInfo{state: state}
		m.review.set(key, entry)
	}
	return entry
}

// handBack: the author hands the MR back. It counts only while a named reviewer's answer is
// waiting on the author, so a repeated hand-back changes nothing. Starts a new round.
func handBack(m *model, e *env, seenInGitLab bool) {
	waiting := false
	for _, p := range namedReviewers(m, e) {
		if entry, ok := m.review.get(userKey(p.GitlabUsername)); ok && entry.passedToAuthor {
			waiting = true
			break
		}
	}
	if !waiting {
		return
	}
	for _, key := range m.review.keys {
		entry := m.review.vals[key]
		if !entry.passedToAuthor {
			continue
		}
		entry.passedToAuthor = false
		// A re-request in GitLab resets GitLab's reviewer state. "Hand back" in Balto leaves GitLab as it is.
		if seenInGitLab {
			entry.state = ReviewUnreviewed
		}
	}
	m.round++
}

func respond(m *model, e *env, at int64, username string) {
	if p := isNamed(m, e, username); p != nil {
		m.responses = append(m.responses, response{at: at, person: *p})
	}
}

func approve(m *model, e *env, at int64, user GitLabUserRef) {
	key := userKey(user.Username)
	if !m.approvers.has(key) {
		m.approvers.set(key, approverEntry{user: user, at: at})
	}
	entry := info(m, user.Username)
	entry.state = ReviewApproved
	entry.passedToAuthor = false
	respond(m, e, at, user.Username)
}

func removeApproval(m *model, user GitLabUserRef) {
	key := userKey(user.Username)
	m.approvers.delete(key)
	if entry, ok := m.review.get(key); ok && entry.state == ReviewApproved {
		entry.state = ReviewUnreviewed
	}
}

func answered(m *model, e *env, at int64, user GitLabUserRef, state ReviewState) {
	// Only a named reviewer's answer passes the MR to the author (row 9).
	if isNamed(m, e, user.Username) == nil {
		return
	}
	// Approved with comments: the approval stands and the comments are optional (UC-10 A2).
	if state == ReviewReviewed && m.approvers.has(userKey(user.Username)) {
		return
	}
	entry := info(m, user.Username)
	entry.state = state
	entry.passedToAuthor = true
	respond(m, e, at, user.Username)
}

func applyMutation(m *model, e *env, at int64, mu mutation) {
	switch mu.typ {
	case mutContext:
		m.context = mu.context
	case mutReviewers:
		now := individuals(mu.users)
		// GitLab's reviewer field changed to other people: GitLab named last.
		if len(now) > 0 && strings.Join(now, "\n") != strings.Join(individuals(m.gitlabReviewers), "\n") {
			m.baltoNamedLast = false
		}
		m.gitlabReviewers = mu.users
	case mutStatus:
		m.status = mu.status
	case mutDraft:
		m.draft = mu.value
	case mutApproval:
		if mu.value {
			approve(m, e, at, mu.user)
		} else {
			removeApproval(m, mu.user)
		}
	case mutReviewerState:
		// GitLab's reviewer state changed and the activity gave no time for it.
		entry := info(m, mu.user.Username)
		if entry.state == mu.state {
			return
		}
		if mu.state == ReviewUnreviewed && entry.passedToAuthor {
			handBack(m, e, true)
		}
		entry.state = mu.state
		if mu.state == ReviewReviewed || mu.state == ReviewRequestedChanges {
			answered(m, e, at, mu.user, mu.state)
		}
	case mutAction:
		applyAction(m, e, at, mu.action)
	case mutActivity:
		switch mu.kind {
		case ActivityMarkedReady:
			m.draft = false
		case ActivityMarkedDraft:
			m.draft = true
		case ActivityMerged:
			m.status = StatusMerged
		case ActivityClosed:
			m.status = StatusClosed
		case ActivityReopened:
			m.status = StatusOpened
		case ActivityReviewRequested:
			handBack(m, e, true)
		case ActivityReviewSubmitted:
			answered(m, e, at, mu.actor, ReviewReviewed)
		case ActivityChangesRequested:
			answered(m, e, at, mu.actor, ReviewRequestedChanges)
		case ActivityApproved:
			approve(m, e, at, mu.actor)
		case ActivityApprovalRemoved:
			removeApproval(m, mu.actor)
		}
	}
}

func applyAction(m *model, e *env, at int64, action BaltoAction) {
	when := clock.InstantOfMs(at)
	responded := func(memberID string) {
		for _, p := range namedReviewers(m, e) {
			if p.MemberID != nil && *p.MemberID == memberID {
				m.responses = append(m.responses, response{at: at, person: p})
				return
			}
		}
	}
	switch action.Type {
	case ActionHandBack:
		handBack(m, e, false)
	case ActionAssignReviewer:
		m.baltoReviewers = append([]string{action.Reviewer}, action.Others...)
		m.baltoNamedLast = true
	case ActionMarkUrgent:
		m.urgent = true
	case ActionCommit:
		// UC-07 A1: a commitment is a response. The reviewer still holds the MR.
		responded(action.Reviewer)
		m.commitments = append(m.commitments, Commitment{MemberID: action.Reviewer, PromisedFor: action.PromisedFor, Round: m.round, At: when})
	case ActionHandOff:
		// UC-07: the one who hands off is replaced, or with nobody to take it the MR needs a reviewer again (E1).
		responded(action.From)
		others := []string{}
		for _, p := range namedReviewers(m, e) {
			if p.MemberID != nil && *p.MemberID != action.From {
				others = append(others, *p.MemberID)
			}
		}
		next := others
		if action.To != nil && !contains(others, *action.To) {
			next = append(append([]string{}, others...), *action.To)
		}
		m.baltoReviewers = next
		m.baltoNamedLast = true
		var reason *HandOffReason
		if action.Reason != nil {
			r := HandOffReason(*action.Reason)
			reason = &r
		}
		m.handOffs = append(m.handOffs, HandOff{From: action.From, To: action.To, Reason: reason, At: when})
	case ActionSnooze, ActionNudge:
	}
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

func toSnapshot(m *model, e *env) MrSnapshot {
	reviewers := []SnapshotReviewer{}
	for _, p := range namedReviewers(m, e) {
		key := userKey(p.GitlabUsername)
		entry, ok := m.review.get(key)
		approved := m.approvers.has(key)
		state := ReviewUnreviewed
		passed := false
		if ok {
			state = entry.state
			passed = entry.passedToAuthor
		}
		if approved {
			state = ReviewApproved
		}
		reviewers = append(reviewers, SnapshotReviewer{Person: p, ReviewState: state, Approved: approved, PassedToAuthor: passed})
	}
	var still *int
	if total := m.context.approvalsTotal; total != nil {
		n := max(0, *total-m.approvers.size())
		still = &n
	}
	return MrSnapshot{
		Status: m.status,
		Draft:  m.draft,
		Lane:   e.lane,
		// The replay input carries no verification yet (Phase 3), so row 1 never matches in a replay.
		Verification:     nil,
		AccountableHuman: accountableHuman(m, e),
		Pipeline:         m.context.pipeline,
		HasConflicts:     m.context.hasConflicts,
		AiChecksEnabled:  e.aiChecksEnabled,
		Urgent:           m.urgent,
		// An observation does not say whether the AI review is still running (Phase 2).
		AiReviewRunning:        false,
		AiFindingsOpen:         m.context.aiFindingsOpen,
		HasEvidenceBlock:       m.context.hasEvidenceBlock,
		Reviewers:              reviewers,
		ApprovalsStillRequired: still,
	}
}
