package app

// The baseline report (UC-13): team numbers per week, in working hours. Team-level only: nothing
// here is attributed to a person (constitution article 5), and every speed number comes with its
// health checks (article 6). Legacy core/insights/baseline.ts.

import (
	"context"
	"math"
	"slices"
	"sort"
	"strconv"
	"time"

	"balto/internal/domain/core"
	"balto/internal/domain/timeline"
	"balto/internal/store"
)

// MinMrsForPercentiles is UC-13 E1.
const MinMrsForPercentiles = 20

const (
	dayMinutes   = 24 * 60 // "waited more than 24 working hours"
	baselineDays = 90
)

// BaselineSpeed are a week's speed numbers.
type BaselineSpeed struct {
	FirstResponseP75 *int    `json:"firstResponseP75"`
	FirstResponseP90 *int    `json:"firstResponseP90"`
	TimeInReviewP75  *int    `json:"timeInReviewP75"`
	TimeInReviewP90  *int    `json:"timeInReviewP90"`
	ShareOver24h     float64 `json:"shareOver24h"`
}

// BaselineHealth are a week's health checks.
type BaselineHealth struct {
	ApprovalsWithoutComments int `json:"approvalsWithoutComments"`
	ApprovalsWithinAMinute   int `json:"approvalsWithinAMinute"`
}

// BaselineWeek is one week of the baseline.
type BaselineWeek struct {
	WeekStart string         `json:"weekStart"`
	MrCount   int            `json:"mrCount"`
	Partial   bool           `json:"partial"`
	Speed     *BaselineSpeed `json:"speed"`
	Health    BaselineHealth `json:"health"`
}

// WhereTimeWent is the working minutes by holder.
type WhereTimeWent struct {
	Reviewer int `json:"reviewer"`
	Author   int `json:"author"`
	Pipeline int `json:"pipeline"`
	Nobody   int `json:"nobody"`
}

// SlowMr is one of the slowest MRs.
type SlowMr struct {
	ID                  string `json:"id"`
	Reference           string `json:"reference"`
	Title               string `json:"title"`
	ProjectName         string `json:"projectName"`
	TimeInReviewMinutes int    `json:"timeInReviewMinutes"`
	WaitedOver24h       bool   `json:"waitedOver24h"`
}

// ImportState is UC-13 E3, UC-01 E7: null when no import was started; while one runs, the baseline is partial.
type ImportState struct {
	Percent *int `json:"percent"`
	Done    bool `json:"done"`
}

// Baseline is the Baseline schema.
type Baseline struct {
	MrCount         int            `json:"mrCount"`
	EnoughData      bool           `json:"enoughData"`
	IncompleteCount int            `json:"incompleteCount"`
	HistoryImport   *ImportState   `json:"historyImport"`
	Weeks           []BaselineWeek `json:"weeks"`
	WhereTimeWent   WhereTimeWent  `json:"whereTimeWent"`
	Slowest         []SlowMr       `json:"slowest"`
}

// BaselineFilter narrows the baseline. ProjectIDs nil: every project. Authored "" or all: everyone.
type BaselineFilter struct {
	ProjectIDs []string
	Authored   string // all | agent | human
}

// WeekStart is the Monday of the week a moment falls in, in UTC, as YYYY-MM-DD.
func WeekStart(instant string) string {
	t := parseISO(instant)
	sinceMonday := (int(t.Weekday()) + 6) % 7
	return time.Date(t.Year(), t.Month(), t.Day()-sinceMonday, 0, 0, 0, 0, time.UTC).Format("2006-01-02")
}

// ComputeBaseline is UC-13.
func ComputeBaseline(all []core.MergeRequestDoc, projectNames map[string]string, now time.Time, filter BaselineFilter, imports []core.HistoryImport) Baseline {
	historyImport := ImportStateOf(imports)
	importing := historyImport != nil && !historyImport.Done
	since := iso(now.Add(-baselineDays * 24 * time.Hour))
	inScope := []core.MergeRequestDoc{}
	for _, mr := range all {
		if filter.ProjectIDs != nil && !slices.Contains(filter.ProjectIDs, mr.ProjectID) {
			continue
		}
		if filter.Authored != "" && filter.Authored != "all" && mr.AgentAuthored != (filter.Authored == "agent") {
			continue
		}
		inScope = append(inScope, mr)
	}
	// UC-13 E2: an MR whose timeline could not be derived is counted, not measured.
	incomplete := 0
	merged := []core.MergeRequestDoc{}
	for _, mr := range inScope {
		if mr.State == nil {
			incomplete++
		} else if mr.MergedAt != nil && *mr.MergedAt >= since {
			merged = append(merged, mr)
		}
	}
	enoughData := len(merged) >= MinMrsForPercentiles
	thisWeek := WeekStart(iso(now))

	byWeek := map[string][]core.MergeRequestDoc{}
	keys := []string{}
	for _, mr := range merged {
		key := WeekStart(*mr.MergedAt)
		if _, ok := byWeek[key]; !ok {
			keys = append(keys, key)
		}
		byWeek[key] = append(byWeek[key], mr)
	}
	sort.Strings(keys)
	weeks := []BaselineWeek{}
	for _, start := range keys {
		mrs := byWeek[start]
		week := BaselineWeek{WeekStart: start, MrCount: len(mrs), Partial: start == thisWeek || importing}
		if enoughData {
			responses := []int{}
			inReview := []int{}
			over := 0
			for _, m := range mrs {
				if m.FirstResponseMinutes != nil {
					responses = append(responses, *m.FirstResponseMinutes)
				}
				inReview = append(inReview, m.TimeInReviewMinutes)
				if m.TimeInReviewMinutes > dayMinutes {
					over++
				}
			}
			week.Speed = &BaselineSpeed{
				FirstResponseP75: core.Percentile(responses, 75),
				FirstResponseP90: core.Percentile(responses, 90),
				TimeInReviewP75:  core.Percentile(inReview, 75),
				TimeInReviewP90:  core.Percentile(inReview, 90),
				ShareOver24h:     float64(over) / float64(len(mrs)),
			}
		}
		for _, m := range mrs {
			if m.Health.ApprovedWithoutComments {
				week.Health.ApprovalsWithoutComments++
			}
			if m.Health.ApprovedWithinAMinute {
				week.Health.ApprovalsWithinAMinute++
			}
		}
		weeks = append(weeks, week)
	}

	var where WhereTimeWent
	for _, mr := range merged {
		for _, interval := range mr.Timeline {
			switch interval.Holder.Kind {
			case timeline.HolderReviewers:
				where.Reviewer += interval.WorkingMinutes
			case timeline.HolderAuthor:
				where.Author += interval.WorkingMinutes
			case timeline.HolderAutomation:
				where.Pipeline += interval.WorkingMinutes
			case timeline.HolderNobody:
				where.Nobody += interval.WorkingMinutes
			}
		}
	}

	sorted := append([]core.MergeRequestDoc{}, merged...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].TimeInReviewMinutes > sorted[j].TimeInReviewMinutes })
	if len(sorted) > 10 {
		sorted = sorted[:10]
	}
	slowest := []SlowMr{}
	for _, mr := range sorted {
		slowest = append(slowest, SlowMr{ID: mr.ID, Reference: "!" + itoa(mr.GitlabIid), Title: mr.Title, ProjectName: projectNames[mr.ProjectID], TimeInReviewMinutes: mr.TimeInReviewMinutes, WaitedOver24h: mr.TimeInReviewMinutes > dayMinutes})
	}
	return Baseline{MrCount: len(merged), EnoughData: enoughData, IncompleteCount: incomplete, HistoryImport: historyImport, Weeks: weeks, WhereTimeWent: where, Slowest: slowest}
}

// ImportStateOf is one state for the imports of the projects in view: done when all are, a
// percentage when every total is known.
func ImportStateOf(imports []core.HistoryImport) *ImportState {
	if len(imports) == 0 {
		return nil
	}
	done, known := true, true
	total, read := 0, 0
	for _, i := range imports {
		done = done && i.Done
		known = known && (i.Done || i.Total != nil)
		t := i.Read
		if i.Total != nil {
			t = *i.Total
		}
		total += t
		read += int(math.Min(float64(i.Read), float64(t)))
	}
	var percent *int
	switch {
	case done:
		percent = ptr(100)
	case known && total > 0:
		percent = ptr(int(math.Min(99, math.Floor(float64(read)/float64(total)*100))))
	case known:
		percent = ptr(0)
	}
	return &ImportState{Percent: percent, Done: done}
}

func itoa(n int) string { return strconv.Itoa(n) }

// BaselineFor is GET /insights/baseline for the member's team. projectIDs nil: every project.
func BaselineFor(ctx context.Context, d *Deps, member *core.MemberDoc, projects []core.ProjectDoc, projectIDs []string, authored string) (Baseline, error) {
	mrs, err := store.Query[core.MergeRequestDoc](ctx, d.Store, core.CMergeRequests, []store.Filter{store.F("teamId", store.Eq, member.TeamID), store.F("open", store.Eq, false)})
	if err != nil {
		return Baseline{}, err
	}
	if authored != "agent" && authored != "human" {
		authored = "all"
	}
	names := map[string]string{}
	imports := []core.HistoryImport{}
	for _, p := range projects {
		names[p.ID] = p.Name
		if p.ArchivedAt == nil && (projectIDs == nil || slices.Contains(projectIDs, p.ID)) && p.HistoryImport != nil {
			imports = append(imports, *p.HistoryImport)
		}
	}
	return ComputeBaseline(mrs, names, d.Now(), BaselineFilter{ProjectIDs: projectIDs, Authored: authored}, imports), nil
}
