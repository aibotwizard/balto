package app

// Observation intake (UC-04, UC-24): checks the scope, drops duplicates and stores each
// observation unchanged with the member and token that sent it. Legacy intake/intake.ts.

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"
	"unicode/utf8"

	"balto/internal/domain/core"
	"balto/internal/domain/timeline"
	"balto/internal/store"
)

// lastSeenEvery: an unchanged MR costs at most one write per five minutes.
const lastSeenEvery = 5 * time.Minute

// StillTheSame is UC-24 A8: an MR that looks exactly as the sending browser last sent it in full.
type StillTheSame struct {
	GitlabURL   string           `json:"gitlabUrl"`
	ProjectPath string           `json:"projectPath"`
	Iid         int              `json:"iid"`
	WebURL      string           `json:"webUrl"`
	Fingerprint string           `json:"fingerprint"`
	Trigger     timeline.Trigger `json:"trigger"`
}

// HistoryImportProgress is how far a browser's history import of a project has come.
type HistoryImportProgress struct {
	ProjectPath string `json:"projectPath"`
	Read        int    `json:"read"`
	Total       *int   `json:"total"`
	Done        bool   `json:"done"`
}

// Batch is the ObservationBatch schema.
type Batch struct {
	Observations     []timeline.MrObservation `json:"observations"`
	StillTheSame     []StillTheSame           `json:"stillTheSame"`
	Complete         bool                     `json:"complete"`
	ProjectPath      *string                  `json:"projectPath"`
	ExtensionVersion *string                  `json:"extensionVersion"`
	GitlabUser       *timeline.GitLabUserRef  `json:"gitlabUser"`
	HistoryImport    *HistoryImportProgress   `json:"historyImport"`
}

// Outcome is what Balto did with one MR of a batch.
type Outcome struct {
	WebURL         string `json:"webUrl"`
	Outcome        string `json:"outcome"` // stored | unchanged | refused | send_in_full
	Reason         string `json:"reason,omitempty"`
	MergeRequestID string `json:"mergeRequestId,omitempty"`
}

// ObservationResult is the ObservationResult schema.
type ObservationResult struct {
	Results    []Outcome       `json:"results"`
	FreshLooks []FreshLookView `json:"freshLooks"`
}

// Sender is who sent a batch: the member, the token and how.
type Sender struct {
	Member  *core.MemberDoc
	TokenID *string
	Source  core.RawEventSource // extension | api_client | by_hand
}

// Canonical writes a JSON value with keys in code-point order, so that the same observation always
// gives the same text, here and in the extension (extension/src/background/sync/fingerprint.ts).
// Strings are written as JavaScript's JSON.stringify writes them. A locale must not change it.
func Canonical(value any) string {
	var b strings.Builder
	writeCanonical(&b, value)
	return b.String()
}

func writeCanonical(b *strings.Builder, value any) {
	switch v := value.(type) {
	case nil:
		b.WriteString("null")
	case bool:
		if v {
			b.WriteString("true")
		} else {
			b.WriteString("false")
		}
	case string:
		writeJSString(b, v)
	case json.Number:
		b.WriteString(jsNumber(v))
	case float64:
		b.WriteString(jsNumber(json.Number(strconv.FormatFloat(v, 'g', -1, 64))))
	case []any:
		b.WriteByte('[')
		for i, item := range v {
			if i > 0 {
				b.WriteByte(',')
			}
			writeCanonical(b, item)
		}
		b.WriteByte(']')
	case map[string]any:
		keys := make([]string, 0, len(v))
		for k := range v {
			keys = append(keys, k)
		}
		// Code-point order, as JavaScript's < on strings (UTF-16 code units).
		sort.Slice(keys, func(i, j int) bool { return utf16Less(keys[i], keys[j]) })
		b.WriteByte('{')
		for i, k := range keys {
			if i > 0 {
				b.WriteByte(',')
			}
			writeJSString(b, k)
			b.WriteByte(':')
			writeCanonical(b, v[k])
		}
		b.WriteByte('}')
	default:
		encoded, _ := json.Marshal(v)
		b.Write(encoded)
	}
}

func utf16Less(a, b string) bool {
	ua, ub := utf16.Encode([]rune(a)), utf16.Encode([]rune(b))
	for i := 0; i < len(ua) && i < len(ub); i++ {
		if ua[i] != ub[i] {
			return ua[i] < ub[i]
		}
	}
	return len(ua) < len(ub)
}

// jsNumber writes a number as JavaScript does for the integers and plain decimals of an observation.
func jsNumber(n json.Number) string {
	if i, err := n.Int64(); err == nil {
		return strconv.FormatInt(i, 10)
	}
	f, err := n.Float64()
	if err != nil {
		return n.String()
	}
	if f == float64(int64(f)) && f < 1e21 && f > -1e21 {
		return strconv.FormatInt(int64(f), 10)
	}
	return strconv.FormatFloat(f, 'g', -1, 64)
}

// writeJSString writes a string as JSON.stringify does: only ", \ and control characters escaped.
func writeJSString(b *strings.Builder, s string) {
	b.WriteByte('"')
	for i := 0; i < len(s); {
		r, size := utf8.DecodeRuneInString(s[i:])
		i += size
		switch r {
		case '"':
			b.WriteString(`\"`)
		case '\\':
			b.WriteString(`\\`)
		case '\b':
			b.WriteString(`\b`)
		case '\f':
			b.WriteString(`\f`)
		case '\n':
			b.WriteString(`\n`)
		case '\r':
			b.WriteString(`\r`)
		case '\t':
			b.WriteString(`\t`)
		default:
			if r < 0x20 {
				fmt.Fprintf(b, `\u%04x`, r)
			} else {
				b.WriteRune(r)
			}
		}
	}
	b.WriteByte('"')
}

// FingerprintOf is GitLab's update time and the observed fields. How it was read does not count.
func FingerprintOf(observation *timeline.MrObservation) string {
	encoded, _ := json.Marshal(observation)
	dec := json.NewDecoder(bytes.NewReader(encoded))
	dec.UseNumber()
	var observed map[string]any
	_ = dec.Decode(&observed)
	delete(observed, "trigger")
	delete(observed, "readerVersion")
	delete(observed, "gitlabVersion")
	sum := sha256.Sum256([]byte(Canonical(observed)))
	return hex.EncodeToString(sum[:])[:32]
}

// DedupeKey is the MR's identity and the fingerprint of what was observed.
func DedupeKey(mergeRequestID string, observation *timeline.MrObservation) string {
	return mergeRequestID + "_" + FingerprintOf(observation)
}

// MergeRequestID is an MR's id: its project and its number.
func MergeRequestID(projectID string, iid int) string { return projectID + "_" + strconv.Itoa(iid) }

// ReceiveObservations stores a batch (UC-04, UC-24) and rebuilds the MRs that changed.
func ReceiveObservations(ctx context.Context, d *Deps, sender Sender, batch Batch) (ObservationResult, error) {
	member := sender.Member
	now := d.Now()
	nowISO := iso(now)
	team, err := store.Get[core.TeamDoc](ctx, d.Store, core.CTeams, member.TeamID)
	if err != nil {
		return ObservationResult{}, err
	}
	all, err := store.Query[core.ProjectDoc](ctx, d.Store, core.CProjects, []store.Filter{store.F("teamId", store.Eq, member.TeamID)})
	if err != nil {
		return ObservationResult{}, err
	}
	byPath := map[string]*core.ProjectDoc{}
	for i := range all {
		if all[i].ArchivedAt == nil {
			byPath[strings.ToLower(all[i].GitlabPath)] = &all[i]
		}
	}
	results := []Outcome{}
	changed := false

	// The extension reported: note when, and learn the member's GitLab username from it (UC-19 step 6).
	// This comes first, so that the timelines built below already know who the member is in GitLab.
	memberPatch := map[string]any{}
	if member.ExtensionLastReportAt == nil || now.Sub(parseISO(*member.ExtensionLastReportAt)) > lastSeenEvery {
		memberPatch["extensionLastReportAt"] = nowISO
	}
	learnedUsername := false
	if batch.GitlabUser != nil && !batch.GitlabUser.IsBot && member.GitlabUsername == nil {
		memberPatch["gitlabUsername"] = batch.GitlabUser.Username
		learnedUsername = true
	}
	if len(memberPatch) > 0 {
		if err := d.Store.Update(ctx, core.CMembers, member.ID, memberPatch); err != nil {
			return ObservationResult{}, err
		}
		changed = true
	}

	// UC-04 E6: only the team's GitLab address and its tracked projects. Gives the reason when not.
	scopeOf := func(gitlabURL, webURL, projectPath string) (*core.ProjectDoc, string) {
		base, bad := NormaliseBaseAddress(gitlabURL)
		if team == nil || team.GitlabURL == nil || *team.GitlabURL == "" || bad != "" || base != *team.GitlabURL || !IsUnder(*team.GitlabURL, webURL) {
			return nil, "This is not the team's GitLab address."
		}
		if p := byPath[strings.ToLower(projectPath)]; p != nil {
			return p, ""
		}
		return nil, "This project is not tracked, or is archived."
	}
	// "Last seen" costs at most one write per MR in five minutes.
	touchLastSeen := func(id string, existing *core.MergeRequestDoc) error {
		if existing != nil && now.Sub(parseISO(existing.LastSeenAt)) <= lastSeenEvery {
			return nil
		}
		changed = true
		return d.Store.Update(ctx, core.CMergeRequests, id, map[string]any{"lastSeenAt": nowISO, "lastSeenBy": member.ID})
	}
	type seen struct {
		projectPath string
		iid         int
	}
	seenInSnapshot := []seen{}

	for i := range batch.Observations {
		observation := &batch.Observations[i]
		// UC-26: only the app records an MR by hand. A token sends what a reader saw.
		if (observation.Trigger == timeline.TriggerByHand) != (sender.Source == core.SourceByHand) {
			reason := "Only the Balto app records steps by hand."
			if sender.Source == core.SourceByHand {
				reason = "Not entered by hand."
			}
			results = append(results, Outcome{WebURL: observation.WebURL, Outcome: "refused", Reason: reason})
			continue
		}
		project, reason := scopeOf(observation.GitlabURL, observation.WebURL, observation.ProjectPath)
		if project == nil {
			results = append(results, Outcome{WebURL: observation.WebURL, Outcome: "refused", Reason: reason})
			continue
		}
		seenInSnapshot = append(seenInSnapshot, seen{observation.ProjectPath, observation.Iid})

		id := MergeRequestID(project.ID, observation.Iid)
		eventID := DedupeKey(id, observation)
		existing, err := store.Get[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, id)
		if err != nil {
			return ObservationResult{}, err
		}
		if existing == nil {
			var jiraKey *string
			if len(observation.JiraKeys) > 0 {
				jiraKey = &observation.JiraKeys[0]
			}
			mr := core.MergeRequestDoc{
				TeamID: member.TeamID, ProjectID: project.ID, GitlabIid: observation.Iid, Title: observation.Title, WebURL: observation.WebURL,
				Open: observation.State == timeline.StatusOpened, Round: 1, Timeline: []timeline.TimelineInterval{},
				AuthorName: observation.Author.Name, AgentAuthored: observation.Author.IsBot, Draft: observation.Draft,
				Pipeline: observation.Pipeline, ChangedLines: observation.ChangedLines, JiraKey: jiraKey,
				LastSeenAt: nowISO, LastSeenBy: &member.ID, GitlabUpdatedAt: observation.GitlabUpdatedAt,
			}
			if sender.Source == core.SourceByHand {
				mr.EnteredBy = &member.ID
			}
			// Two browsers may report a new MR at the same moment: the second create is not an error.
			if err := d.Store.Create(ctx, core.CMergeRequests, id, mr); err != nil && !errors.Is(err, store.ErrAlreadyExists) {
				return ObservationResult{}, err
			}
		}

		event := core.RawEventDoc{
			TeamID: member.TeamID, MergeRequestID: id, Source: sender.Source, ReportedBy: member.ID, ApiTokenID: sender.TokenID,
			ReceivedAt: nowISO, GitlabUpdatedAt: observation.GitlabUpdatedAt, Observation: observation,
		}
		stored := true
		// Append-only: never updated, never deleted.
		if err := d.Store.Create(ctx, core.CRawEvents, eventID, event); err != nil {
			if !errors.Is(err, store.ErrAlreadyExists) {
				return ObservationResult{}, err
			}
			stored = false // UC-04 step 3, E2, UC-24 E8: nothing differs, only "last seen" moves
		}

		if stored {
			if err := d.Store.Update(ctx, core.CMergeRequests, id, map[string]any{"lastSeenAt": nowISO, "lastSeenBy": member.ID}); err != nil {
				return ObservationResult{}, err
			}
			if err := ProcessMergeRequest(ctx, d, id); err != nil {
				return ObservationResult{}, err
			}
			changed = true
		} else if err := touchLastSeen(id, existing); err != nil {
			return ObservationResult{}, err
		}
		if err := AnswerFreshLook(ctx, d, id); err != nil {
			return ObservationResult{}, err
		}
		outcome := "stored"
		if !stored {
			outcome = "unchanged"
		}
		results = append(results, Outcome{WebURL: observation.WebURL, Outcome: outcome, MergeRequestID: id})
	}

	// UC-24 A8: "still the same" counts only when Balto holds exactly that observation. Otherwise the
	// extension is asked to send it in full, so nothing is ever inferred from a fingerprint alone.
	for _, same := range batch.StillTheSame {
		project, reason := scopeOf(same.GitlabURL, same.WebURL, same.ProjectPath)
		if project == nil {
			results = append(results, Outcome{WebURL: same.WebURL, Outcome: "refused", Reason: reason})
			continue
		}
		id := MergeRequestID(project.ID, same.Iid)
		existing, err := store.Get[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, id)
		if err != nil {
			return ObservationResult{}, err
		}
		event, err := store.Get[core.RawEventDoc](ctx, d.Store, core.CRawEvents, id+"_"+same.Fingerprint)
		if err != nil {
			return ObservationResult{}, err
		}
		if existing == nil || event == nil || event.TeamID != member.TeamID {
			results = append(results, Outcome{WebURL: same.WebURL, Outcome: "send_in_full"})
			continue
		}
		seenInSnapshot = append(seenInSnapshot, seen{same.ProjectPath, same.Iid})
		if err := touchLastSeen(id, existing); err != nil {
			return ObservationResult{}, err
		}
		if err := AnswerFreshLook(ctx, d, id); err != nil {
			return ObservationResult{}, err
		}
		results = append(results, Outcome{WebURL: same.WebURL, Outcome: "unchanged", MergeRequestID: id})
	}

	// UC-01 step 8, E7: how far this browser's history import of a project has come.
	if hi := batch.HistoryImport; hi != nil {
		if project := byPath[strings.ToLower(hi.ProjectPath)]; project != nil {
			progress := core.HistoryImport{Read: hi.Read, Total: hi.Total, Done: hi.Done, By: member.ID, UpdatedAt: nowISO}
			if err := d.Store.Update(ctx, core.CProjects, project.ID, map[string]any{"historyImport": progress}); err != nil {
				return ObservationResult{}, err
			}
			changed = true
		}
	}

	// UC-24 step 4: MRs Balto holds as open that a complete snapshot did not contain.
	freshLooks := []FreshLookView{}
	var snapshotProject *core.ProjectDoc
	if batch.Complete && batch.ProjectPath != nil && *batch.ProjectPath != "" {
		snapshotProject = byPath[strings.ToLower(*batch.ProjectPath)]
	}
	if snapshotProject != nil {
		seenIids := map[int]bool{}
		for _, o := range seenInSnapshot {
			if strings.EqualFold(o.projectPath, snapshotProject.GitlabPath) {
				seenIids[o.iid] = true
			}
		}
		open, err := store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{store.F("projectId", store.Eq, snapshotProject.ID), store.F("open", store.Eq, true)})
		if err != nil {
			return ObservationResult{}, err
		}
		for _, mr := range open {
			if mr.TeamID != member.TeamID || seenIids[mr.GitlabIid] {
				continue
			}
			look, err := WantFreshLook(ctx, d, FreshLookWanted{TeamID: member.TeamID, ProjectID: snapshotProject.ID, MergeRequestID: mr.ID, WebURL: mr.WebURL, ProjectPath: snapshotProject.GitlabPath, Iid: mr.GitlabIid, Reason: "missing_from_snapshot"})
			if err != nil {
				return ObservationResult{}, err
			}
			freshLooks = append(freshLooks, look)
		}
	}

	refused := 0
	for _, r := range results {
		if r.Outcome == "refused" {
			refused++
		}
	}
	if refused > 0 {
		target := "session"
		if sender.TokenID != nil {
			target = *sender.TokenID
		}
		if err := Audit(ctx, d, AuditInput{TeamID: member.TeamID, Target: "token:" + target, Action: "observations_refused", Cause: "member:" + member.ID, Detail: map[string]any{"count": refused}}); err != nil {
			return ObservationResult{}, err
		}
	}

	// A member who was unknown in GitLab until now may be the author or reviewer of MRs seen earlier.
	if learnedUsername {
		if err := ReprocessOpenMergeRequests(ctx, d, member.TeamID); err != nil {
			return ObservationResult{}, err
		}
	}
	if changed {
		if err := TouchTeam(ctx, d, member.TeamID); err != nil {
			return ObservationResult{}, err
		}
		// The worker names reviewers and sends reminders: it runs soon after something arrived.
		if d.Wake != nil {
			d.Wake()
		}
	}
	return ObservationResult{Results: results, FreshLooks: freshLooks}, nil
}

// RecomputeClocks is UC-12 A6, A5, step 2: a calendar change reaching into the past recomputes the
// clocks of every MR whose timeline runs on or after that moment. Reminders already sent are not
// withdrawn. since nil: nothing to recompute.
func RecomputeClocks(ctx context.Context, d *Deps, teamID string, since *string) error {
	if since == nil || *since >= d.NowISO() {
		return nil
	}
	mrs, err := store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		return err
	}
	affected := []string{}
	for _, mr := range mrs {
		touches := mr.Open
		for _, i := range mr.Timeline {
			end := mr.LastSeenAt
			if i.EndedAt != nil {
				end = *i.EndedAt
			}
			touches = touches || end >= *since
		}
		if touches {
			affected = append(affected, mr.ID)
		}
	}
	if len(affected) > 500 {
		affected = affected[:500]
	}
	for _, id := range affected {
		if err := ProcessMergeRequest(ctx, d, id); err != nil {
			return err
		}
	}
	return nil
}

// ReprocessOpenMergeRequests rebuilds the open MRs of a team, after something changed that the timelines depend on.
func ReprocessOpenMergeRequests(ctx context.Context, d *Deps, teamID string) error {
	open, err := TeamOpenMergeRequests(ctx, d, teamID)
	if err != nil {
		return err
	}
	if len(open) > 200 {
		open = open[:200]
	}
	for _, mr := range open {
		if err := ProcessMergeRequest(ctx, d, mr.ID); err != nil {
			return err
		}
	}
	return nil
}
