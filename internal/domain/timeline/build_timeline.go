package timeline

// Replays an MR's events into its timeline (C4 section 2, UC-04). Pure: the current time is an
// argument, the working hours are data, and nothing is read from a database or a network.

import (
	"math"
	"sort"
	"strconv"
	"strings"

	"balto/internal/domain/clock"
)

type step struct {
	at       int64
	rank     int
	key      string
	seq      int
	mutation mutation
}

type activity struct {
	at    int64
	kind  ActivityKind
	actor GitLabUserRef
}

// outsideTeamHours: someone who is not a member of the team has no calendar in Balto: Monday to
// Friday, 09:00–17:00 Bern time.
var outsideTeamHours = clock.WorkingHours{
	Pattern:       clock.DefaultPattern,
	TimeOff:       []clock.TimeRange{},
	TeamHolidays:  []string{},
	ReviewWindows: []string{},
}

// rank: steps at the same time are applied in this order, so the result does not depend on which
// observation brought them.
var rank = map[mutationType]int{mutContext: 0, mutReviewers: 1, mutStatus: 2, mutActivity: 3, mutApproval: 4, mutReviewerState: 5, mutAction: 6}

func compareText(a, b string) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	}
	return 0
}

func cmpInt64(a, b int64) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	}
	return 0
}

func holderKey(h Holder) string {
	person := func(p Person) string {
		if p.MemberID != nil {
			return *p.MemberID
		}
		return "@" + userKey(p.GitlabUsername)
	}
	switch h.Kind {
	case HolderAuthor:
		return "author:" + person(*h.Person)
	case HolderReviewers:
		ids := []string{}
		for _, p := range h.People {
			ids = append(ids, person(p))
		}
		return "reviewers:" + strings.Join(ids, ",")
	}
	return string(h.Kind)
}

// activityOf is the valid activity entries, oldest first. An entry without a readable time is "no time from GitLab".
func activityOf(o *MrObservation) []activity {
	list := []activity{}
	for _, entry := range o.Activity {
		if at, ok := clock.ParseInstantMs(entry.At); ok {
			list = append(list, activity{at: at, kind: entry.Kind, actor: entry.Actor})
		}
	}
	sort.SliceStable(list, func(i, j int) bool {
		a, b := list[i], list[j]
		if c := cmpInt64(a.at, b.at); c != 0 {
			return c < 0
		}
		if c := compareText(string(a.kind), string(b.kind)); c != 0 {
			return c < 0
		}
		return compareText(userKey(a.actor.Username), userKey(b.actor.Username)) < 0
	})
	return list
}

func contextOf(o *MrObservation, previousTotal *int) stepContext {
	given := len(o.ApprovedBy)
	left := o.ApprovalsStillRequired
	var approvalsTotal *int
	switch {
	case left == nil:
		approvalsTotal = nil
	case *left > 0:
		n := given + *left
		approvalsTotal = &n
	// Nothing is left: the rule asks for at most what is given. Keep what an earlier observation showed.
	case previousTotal != nil && *previousTotal <= max(1, given):
		n := *previousTotal
		approvalsTotal = &n
	// At least one approval: a project that requires none still gets its review.
	default:
		n := max(1, given)
		approvalsTotal = &n
	}
	aiOpen := 0
	if o.AiFindings != nil {
		aiOpen = o.AiFindings.Open
	}
	return stepContext{
		author:           o.Author,
		assignees:        o.Assignees,
		pipeline:         o.Pipeline,
		hasConflicts:     o.HasConflicts,
		aiFindingsOpen:   aiOpen,
		hasEvidenceBlock: o.HasEvidenceBlock,
		approvalsTotal:   approvalsTotal,
	}
}

type appliedObservation struct {
	event      TimelineEvent
	receivedAt int64
	updatedAt  int64
	updatedOK  bool
}

// appliedObservations is the observations that count, in the order they arrived. An observation
// whose GitLab update time is older than one that arrived before it is kept in storage but
// changes nothing (UC-04 E2).
func appliedObservations(events []TimelineEvent) []appliedObservation {
	timed := []appliedObservation{}
	for _, event := range events {
		receivedAt, ok := clock.ParseInstantMs(event.ReceivedAt)
		if !ok {
			continue
		}
		updatedAt, updatedOK := clock.ParseInstantMs(event.Observation.GitlabUpdatedAt)
		timed = append(timed, appliedObservation{event: event, receivedAt: receivedAt, updatedAt: updatedAt, updatedOK: updatedOK})
	}
	sort.SliceStable(timed, func(i, j int) bool {
		a, b := timed[i], timed[j]
		if c := cmpInt64(a.receivedAt, b.receivedAt); c != 0 {
			return c < 0
		}
		// An unreadable update time compares as JavaScript's NaN: it decides nothing.
		if a.updatedOK && b.updatedOK {
			if c := cmpInt64(a.updatedAt, b.updatedAt); c != 0 {
				return c < 0
			}
		}
		return compareText(a.event.ID, b.event.ID) < 0
	})
	applied := []appliedObservation{}
	var newest int64 = math.MinInt64
	for _, o := range timed {
		updatedAt := newest
		if o.updatedOK {
			updatedAt = o.updatedAt
		}
		if updatedAt < newest {
			continue
		}
		newest = updatedAt
		applied = append(applied, o)
	}
	return applied
}

// BuildTimeline replays an MR's events into its state, holder and intervals.
func BuildTimeline(input ReplayInput) ReplayResult {
	excluded := map[string]bool{}
	for _, id := range input.ExcludedEventIDs {
		excluded[id] = true
	}
	seenIDs := map[string]bool{}
	observationEvents := []TimelineEvent{}
	actionEvents := []TimelineEvent{}
	for _, event := range input.Events {
		if excluded[event.ID] || seenIDs[event.ID] {
			continue
		}
		seenIDs[event.ID] = true
		if event.Kind == EventObservation {
			if event.Observation != nil {
				observationEvents = append(observationEvents, event)
			}
		} else if event.Action != nil {
			actionEvents = append(actionEvents, event)
		}
	}

	observations := appliedObservations(observationEvents)
	if len(observations) == 0 {
		// Nothing has been observed: there is no MR to place on a timeline yet.
		return ReplayResult{
			State:          StateDraft,
			Holder:         Holder{Kind: HolderNone},
			Round:          1,
			Intervals:      []TimelineInterval{},
			NamedReviewers: []Person{},
			ReviewStarted:  []Person{},
			AnsweredBy:     []Person{},
			Commitments:    []Commitment{},
			HandOffs:       []HandOff{},
		}
	}
	first := observations[0]

	// Who is who: GitLab usernames to members, and the names GitLab showed.
	memberByUsername := map[string]string{}
	usernameByMember := map[string]string{}
	nameByMember := map[string]string{}
	for _, member := range input.Members {
		if member.Name != "" {
			nameByMember[member.ID] = member.Name
		}
		if member.GitlabUsername == nil {
			continue
		}
		memberByUsername[userKey(*member.GitlabUsername)] = member.ID
		usernameByMember[member.ID] = *member.GitlabUsername
	}
	directory := map[string]GitLabUserRef{}
	remember := func(u GitLabUserRef) { directory[userKey(u.Username)] = u }
	for _, o := range observations {
		obs := o.event.Observation
		remember(obs.Author)
		for _, u := range obs.Assignees {
			remember(u)
		}
		for _, u := range obs.ApprovedBy {
			remember(u)
		}
		for _, r := range obs.Reviewers {
			remember(r.User)
		}
		for _, a := range obs.Activity {
			remember(a.Actor)
		}
	}
	lane := input.Lane
	if lane == "" {
		lane = LaneStandard
	}
	e := &env{
		lane:            lane,
		aiChecksEnabled: input.AiChecksEnabled,
		resolve: func(u GitLabUserRef) Person {
			var id *string
			if m, ok := memberByUsername[userKey(u.Username)]; ok {
				id = &m
			}
			return Person{MemberID: id, GitlabUsername: u.Username, Name: u.Name}
		},
		memberPerson: func(memberID string) Person {
			username := usernameByMember[memberID]
			id := memberID
			// A reviewer Balto named may never have appeared on this MR in GitLab: then the team's own name for them is used.
			if known, ok := directory[userKey(username)]; ok {
				return Person{MemberID: &id, GitlabUsername: known.Username, Name: known.Name}
			}
			return Person{MemberID: &id, GitlabUsername: username, Name: nameByMember[memberID]}
		},
	}

	// What the MR was before its first known step.
	everything := []activity{}
	for _, o := range observations {
		everything = append(everything, activityOf(o.event.Observation)...)
	}
	sort.SliceStable(everything, func(i, j int) bool { return everything[i].at < everything[j].at })
	initialDraft := first.event.Observation.Draft
	for _, a := range everything {
		if a.kind == ActivityMarkedReady || a.kind == ActivityMarkedDraft {
			initialDraft = a.kind == ActivityMarkedReady
			break
		}
	}
	initialStatus := StatusOpened
	for _, a := range everything {
		if a.kind == ActivityMerged || a.kind == ActivityClosed || a.kind == ActivityReopened {
			if a.kind == ActivityReopened {
				initialStatus = StatusClosed
			}
			break
		}
	}
	initialContext := contextOf(first.event.Observation, nil)
	base := func() *model { return newModel(initialContext, initialStatus, initialDraft) }

	steps := []step{}
	stepKeys := map[string]bool{}
	addStep := func(at int64, mu mutation, key string) {
		t := mu.typ
		if t == mutDraft {
			t = mutStatus
		}
		r := rank[t]
		id := strconv.FormatInt(at, 10) + "|" + strconv.Itoa(r) + "|" + string(mu.typ) + "|" + key
		if stepKeys[id] {
			return
		}
		stepKeys[id] = true
		steps = append(steps, step{at: at, rank: r, key: key, seq: len(steps), mutation: mu})
	}
	sorted := func() []step {
		out := append([]step{}, steps...)
		sort.SliceStable(out, func(i, j int) bool {
			a, b := out[i], out[j]
			if a.at != b.at {
				return a.at < b.at
			}
			if a.rank != b.rank {
				return a.rank < b.rank
			}
			if c := compareText(a.key, b.key); c != 0 {
				return c < 0
			}
			return a.seq < b.seq
		})
		return out
	}
	fold := func() *model {
		m := base()
		for _, s := range sorted() {
			applyMutation(m, e, s.at, s.mutation)
		}
		return m
	}

	actions := append([]TimelineEvent{}, actionEvents...)
	sort.SliceStable(actions, func(i, j int) bool {
		if c := compareText(actions[i].At, actions[j].At); c != 0 {
			return c < 0
		}
		return compareText(actions[i].ID, actions[j].ID) < 0
	})
	for _, action := range actions {
		if at, ok := clock.ParseInstantMs(action.At); ok {
			addStep(at, mutation{typ: mutAction, action: *action.Action}, action.ID)
		}
	}

	knownActivity := map[string]bool{}
	pushes := []int64{}
	var previousTotal *int
	start := first.receivedAt

	for index, o := range observations {
		observation := o.event.Observation
		receivedAt := o.receivedAt

		// 1. What GitLab timed: every activity entry becomes a step at GitLab's own time.
		acts := activityOf(observation)
		fresh := []activity{}
		for _, entry := range acts {
			key := string(entry.kind) + "|" + userKey(entry.actor.Username)
			known := strconv.FormatInt(entry.at, 10) + "|" + key
			if knownActivity[known] {
				continue
			}
			knownActivity[known] = true
			fresh = append(fresh, entry)
			if entry.kind == ActivityPushed {
				pushes = append(pushes, entry.at)
			}
			// At the same time an approval is applied before the comments that came with it (UC-10 A2).
			order := "1"
			if entry.kind == ActivityApproved {
				order = "0"
			}
			addStep(entry.at, mutation{typ: mutActivity, kind: entry.kind, actor: entry.actor}, order+"|"+key)
		}
		// Two approvals by one person with no removal between them: a push took the first away (UC-10 E1).
		lastApproval := map[string]int64{}
		for _, entry := range acts {
			who := userKey(entry.actor.Username)
			if entry.kind == ActivityApprovalRemoved {
				delete(lastApproval, who)
			}
			if entry.kind != ActivityApproved {
				continue
			}
			if earlier, ok := lastApproval[who]; ok {
				var push *activity
				for i := range acts {
					a := acts[i]
					if a.kind == ActivityPushed && a.at > earlier && a.at < entry.at {
						push = &acts[i]
					}
				}
				if push != nil {
					addStep(push.at, mutation{typ: mutApproval, user: entry.actor, value: false}, who)
				}
			}
			lastApproval[who] = entry.at
		}

		// 2. What GitLab does not time: it holds from the first sight of the MR, and a later change
		//    is placed at the time the observation was received.
		context := contextOf(observation, previousTotal)
		previousTotal = context.approvalsTotal
		if index > 0 {
			addStep(receivedAt, mutation{typ: mutContext, context: context}, "")
		}

		// 3. Where the steps so far do not add up to what this observation shows, GitLab gave no
		//    time for the change: place it at the time the observation was received.
		m := fold()
		if m.status != observation.State {
			addStep(receivedAt, mutation{typ: mutStatus, status: observation.State}, "status")
		}
		if m.draft != observation.Draft {
			addStep(receivedAt, mutation{typ: mutDraft, value: observation.Draft}, "draft")
		}

		shown := []GitLabUserRef{}
		for _, r := range observation.Reviewers {
			shown = append(shown, r.User)
		}
		before := map[string]bool{}
		beforeKeys := []string{}
		for _, u := range m.gitlabReviewers {
			k := userKey(u.Username)
			if !before[k] {
				beforeKeys = append(beforeKeys, k)
			}
			before[k] = true
		}
		after := map[string]bool{}
		for _, u := range shown {
			after[userKey(u.Username)] = true
		}
		added := false
		for _, u := range shown {
			if !before[userKey(u.Username)] {
				added = true
			}
		}
		removed := false
		for _, k := range beforeKeys {
			if !after[k] {
				removed = true
			}
		}
		if added || removed {
			// GitLab times the request for review but not whom it asked: a new reviewer is placed at
			// the first request this observation brought.
			when := receivedAt
			if added {
				for _, a := range fresh {
					if a.kind == ActivityReviewRequested {
						when = a.at
						break
					}
				}
			}
			addStep(when, mutation{typ: mutReviewers, users: shown}, "")
			m = fold()
		}

		approved := newOrderedMap[GitLabUserRef]()
		for _, u := range observation.ApprovedBy {
			approved.set(userKey(u.Username), u)
		}
		for _, r := range observation.Reviewers {
			if r.State == ReviewApproved {
				approved.set(userKey(r.User.Username), r.User)
			}
		}
		approvalsChanged := false
		for _, who := range approved.keys {
			if m.approvers.has(who) {
				continue
			}
			addStep(receivedAt, mutation{typ: mutApproval, user: approved.vals[who], value: true}, who)
			approvalsChanged = true
		}
		for _, who := range m.approvers.keys {
			if approved.has(who) {
				continue
			}
			approval := m.approvers.vals[who]
			// An approval that is gone without a recorded removal was reset by the push that followed it.
			when := receivedAt
			var latestPush *int64
			for i := range pushes {
				if pushes[i] > approval.at && (latestPush == nil || pushes[i] > *latestPush) {
					latestPush = &pushes[i]
				}
			}
			if latestPush != nil {
				when = *latestPush
			}
			addStep(when, mutation{typ: mutApproval, user: approval.user, value: false}, who)
			approvalsChanged = true
		}
		if approvalsChanged {
			m = fold()
		}

		for _, r := range observation.Reviewers {
			who := userKey(r.User.Username)
			if approved.has(who) {
				continue
			}
			known := ReviewUnreviewed
			if entry, ok := m.review.get(who); ok {
				known = entry.state
			}
			if known != r.State {
				addStep(receivedAt, mutation{typ: mutReviewerState, user: r.User, state: r.State}, who)
			}
		}
	}
	for _, s := range steps {
		start = min(start, s.at)
	}

	// Replay: the MR after every moment at which something changed.
	ordered := sorted()
	m := base()
	type point struct {
		at     int64
		state  MrState
		holder Holder
		round  int
	}
	points := []point{}
	mark := func(at int64) {
		derived := DeriveState(toSnapshot(m, e))
		points = append(points, point{at: at, state: derived.State, holder: derived.Holder, round: m.round})
	}
	if len(ordered) == 0 || ordered[0].at > start {
		mark(start)
	}
	for i, s := range ordered {
		applyMutation(m, e, s.at, s.mutation)
		if i+1 >= len(ordered) || ordered[i+1].at != s.at {
			mark(s.at)
		}
	}

	// A new interval starts whenever the state or the holder changes.
	workingClock := clock.CreateWorkingClock(func(key string) clock.WorkingHours {
		if strings.HasPrefix(key, "m:") {
			return input.Hours(key[2:])
		}
		return outsideTeamHours
	})
	clockKey := func(p Person) string {
		if p.MemberID == nil {
			return "x"
		}
		return "m:" + *p.MemberID
	}
	owner := accountableHuman(m, e)
	countedFor := func(h Holder) *Person {
		switch h.Kind {
		case HolderAuthor:
			return h.Person
		case HolderReviewers:
			if len(h.People) > 0 {
				return &h.People[0]
			}
			return nil
		case HolderNobody:
			// Unowned time is counted in the author's hours.
			return owner
		}
		return nil
	}
	minutes := func(p *Person, from, to int64) int {
		if p == nil || to <= from {
			return 0
		}
		return int(math.Floor(workingClock.WorkingMinutesBetween(clockKey(*p), clock.InstantOfMs(from), clock.InstantOfMs(to))))
	}

	now, nowOK := clock.ParseInstantMs(input.Now)
	intervals := []TimelineInterval{}
	starts := []int64{}
	openKey := ""
	hasOpen := false
	for _, p := range points {
		key := string(p.state) + "|" + holderKey(p.holder)
		if hasOpen && key == openKey {
			continue
		}
		if n := len(intervals); n > 0 {
			previous := &intervals[n-1]
			ended := clock.InstantOfMs(p.at)
			previous.EndedAt = &ended
			previous.WorkingMinutes = minutes(countedFor(previous.Holder), starts[n-1], p.at)
		}
		intervals = append(intervals, TimelineInterval{
			State:          p.state,
			Holder:         p.holder,
			StartedAt:      clock.InstantOfMs(p.at),
			EndedAt:        nil,
			WorkingMinutes: 0,
			Round:          p.round,
		})
		starts = append(starts, p.at)
		openKey = key
		hasOpen = true
	}
	if n := len(intervals); n > 0 && nowOK {
		intervals[n-1].WorkingMinutes = minutes(countedFor(intervals[n-1].Holder), starts[n-1], now)
	}

	// First response: from the first wait for review to the first answer of a named reviewer.
	var firstResponseMinutes *int
	for i, interval := range intervals {
		if interval.State != StateWaitingForReview {
			continue
		}
		firstWaitStart := starts[i]
		for _, r := range m.responses {
			if r.at >= firstWaitStart {
				p := r.person
				n := minutes(&p, firstWaitStart, r.at)
				firstResponseMinutes = &n
				break
			}
		}
		break
	}

	latest := first
	for _, o := range observations {
		if o.updatedOK {
			latest = o
		}
	}
	state := StateDraft
	holder := Holder{Kind: HolderNone}
	if n := len(points); n > 0 {
		state = points[n-1].state
		holder = points[n-1].holder
	}

	snapshot := toSnapshot(m, e)
	reviewStarted := []Person{}
	answeredBy := []Person{}
	for _, r := range snapshot.Reviewers {
		if r.ReviewState == ReviewStarted && !r.PassedToAuthor {
			reviewStarted = append(reviewStarted, r.Person)
		}
		if r.PassedToAuthor {
			answeredBy = append(answeredBy, r.Person)
		}
	}
	timeInReview := 0
	for _, interval := range intervals {
		if interval.State == StateWaitingForReview {
			timeInReview += interval.WorkingMinutes
		}
	}
	latestObservation := *latest.event.Observation

	return ReplayResult{
		State:                state,
		Holder:               holder,
		Round:                m.round,
		Intervals:            intervals,
		AccountableHuman:     owner,
		AgentAuthored:        m.context.author.IsBot,
		AuthorOutsideTeam:    owner != nil && owner.MemberID == nil,
		NamedReviewers:       namedReviewers(m, e),
		ReviewStarted:        reviewStarted,
		AnsweredBy:           answeredBy,
		Commitments:          m.commitments,
		HandOffs:             m.handOffs,
		Latest:               &latestObservation,
		FirstResponseMinutes: firstResponseMinutes,
		TimeInReviewMinutes:  timeInReview,
	}
}
