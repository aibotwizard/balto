package core

// The rules of the working agreement (UC-03): its values, their ranges, what changed between
// two versions, which version governs a review, and the preview against the last 30 days.
// Pure: no database, no network, no reading the current time.

import (
	"math"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"time"

	"balto/internal/domain/clock"
	"balto/internal/domain/timeline"
)

// ProjectTarget is a project's own response target (UC-03 A2).
type ProjectTarget struct {
	ProjectID             string `json:"projectId"`
	ResponseTargetMinutes int    `json:"responseTargetMinutes"`
}

// AgreementValues: durations are working minutes (constitution article 7). Nothing here names a person.
type AgreementValues struct {
	ResponseTargetMinutes   int `json:"responseTargetMinutes"`
	EscalationBufferMinutes int `json:"escalationBufferMinutes"`
	DailyReminderCap        int `json:"dailyReminderCap"`
	SparringTicketLimit     int `json:"sparringTicketLimit"`
	SparringHintLines       int `json:"sparringHintLines"`
	OpenReviewLimit         int `json:"openReviewLimit"`
	// AuthorOpenMrLimit is UC-03 A1: a prompt for the author, off when null.
	AuthorOpenMrLimit   *int   `json:"authorOpenMrLimit"`
	DigestTime          string `json:"digestTime"`
	PreWeekendCheckTime string `json:"preWeekendCheckTime"`
	// ProjectResponseTargets is UC-03 A2.
	ProjectResponseTargets []ProjectTarget `json:"projectResponseTargets"`
}

// DefaultAgreement is UC-03 step 1. The proposed values are the team's to confirm (plan, section 7).
// Use it by value; its slice is empty and must not be appended to in place.
var DefaultAgreement = AgreementValues{
	ResponseTargetMinutes:   4 * 60,
	EscalationBufferMinutes: 2 * 60,
	DailyReminderCap:        3,
	SparringTicketLimit:     2,
	SparringHintLines:       400,
	OpenReviewLimit:         5,
	AuthorOpenMrLimit:       nil,
	DigestTime:              "09:00",
	PreWeekendCheckTime:     "14:00",
	ProjectResponseTargets:  []ProjectTarget{},
}

// WorkingWeekMinutes is a week of working time: five days of eight hours. UC-03 E1 allows a buffer of at most a week.
const WorkingWeekMinutes = 5 * 8 * 60

// AgreementRange is the allowed range of a number of the agreement.
type AgreementRange struct {
	Min int `json:"min"`
	Max int `json:"max"`
}

// AgreementRanges are the ranges of the numbers of the agreement, by field name.
var AgreementRanges = map[string]AgreementRange{
	"responseTargetMinutes":   {Min: 1, Max: WorkingWeekMinutes},
	"escalationBufferMinutes": {Min: 0, Max: WorkingWeekMinutes},
	"dailyReminderCap":        {Min: 1, Max: 20},
	"sparringTicketLimit":     {Min: 1, Max: 10},
	"sparringHintLines":       {Min: 1, Max: 10_000},
	// Zero is in range and leaves nobody eligible: that is refused at publishing, with its own reason (UC-03 E2).
	"openReviewLimit":   {Min: 0, Max: 50},
	"authorOpenMrLimit": {Min: 1, Max: 50},
}

var agreementLabels = map[string]string{
	"responseTargetMinutes":   "The response target",
	"escalationBufferMinutes": "The escalation buffer",
	"dailyReminderCap":        "The reminder cap",
	"sparringTicketLimit":     "The number of tickets for a sparring partner",
	"sparringHintLines":       "The size above which a sparring partner is suggested",
	"openReviewLimit":         "The limit on open reviews per person",
	"authorOpenMrLimit":       "The limit on open MRs per author",
}

// Invalid is a value outside its range (UC-03 E1).
type Invalid struct {
	Code    string `json:"code"` // out_of_range | invalid_time
	Field   string `json:"field"`
	Message string `json:"message"`
}

// formatHours writes a number of hours as JavaScript writes a number.
func formatHours(minutes int) string {
	return strconv.FormatFloat(float64(minutes)/60, 'f', -1, 64)
}

func rangeMessage(field string) string {
	r := AgreementRanges[field]
	switch field {
	case "responseTargetMinutes":
		return "The response target must be more than 0 and at most " + formatHours(r.Max) + " working hours."
	case "escalationBufferMinutes":
		return "The escalation buffer must be at most one week: " + formatHours(r.Max) + " working hours."
	}
	return agreementLabels[field] + " must be between " + strconv.Itoa(r.Min) + " and " + strconv.Itoa(r.Max) + "."
}

func inRange(field string, value int) bool {
	r := AgreementRanges[field]
	return value >= r.Min && value <= r.Max
}

var twoDigitTime = regexp.MustCompile(`^\d{2}:\d{2}$`)

// InvalidValue is UC-03 E1: the first value outside its range, with the range in words. Nil when all are valid.
func InvalidValue(values AgreementValues) *Invalid {
	numbers := []struct {
		field string
		value int
	}{
		{"responseTargetMinutes", values.ResponseTargetMinutes},
		{"escalationBufferMinutes", values.EscalationBufferMinutes},
		{"dailyReminderCap", values.DailyReminderCap},
		{"sparringTicketLimit", values.SparringTicketLimit},
		{"sparringHintLines", values.SparringHintLines},
		{"openReviewLimit", values.OpenReviewLimit},
	}
	for _, n := range numbers {
		if !inRange(n.field, n.value) {
			return &Invalid{Code: "out_of_range", Field: n.field, Message: rangeMessage(n.field)}
		}
	}
	if values.AuthorOpenMrLimit != nil && !inRange("authorOpenMrLimit", *values.AuthorOpenMrLimit) {
		return &Invalid{Code: "out_of_range", Field: "authorOpenMrLimit", Message: rangeMessage("authorOpenMrLimit")}
	}
	for _, t := range []struct{ field, value string }{{"digestTime", values.DigestTime}, {"preWeekendCheckTime", values.PreWeekendCheckTime}} {
		if _, ok := clock.ParseLocalTime(t.value); !twoDigitTime.MatchString(t.value) || !ok {
			return &Invalid{Code: "invalid_time", Field: t.field, Message: "Enter a time of day, for example 09:00."}
		}
	}
	for _, target := range values.ProjectResponseTargets {
		if !inRange("responseTargetMinutes", target.ResponseTargetMinutes) {
			return &Invalid{Code: "out_of_range", Field: "projectResponseTargets", Message: rangeMessage("responseTargetMinutes")}
		}
	}
	return nil
}

// FieldMessage is a sentence about one field.
type FieldMessage struct {
	Field   string `json:"field"`
	Message string `json:"message"`
}

// NobodyEligible is UC-03 E2: the rule that leaves nobody eligible to review, as a sentence. Nil when somebody is.
func NobodyEligible(values AgreementValues) *FieldMessage {
	if values.OpenReviewLimit == 0 {
		return &FieldMessage{Field: "openReviewLimit", Message: "With at most 0 open reviews per person, nobody can be assigned."}
	}
	return nil
}

// Normalised gives one order and one target per project, so that two equal agreements are stored alike.
func Normalised(values AgreementValues) AgreementValues {
	byProject := map[string]int{}
	for _, t := range values.ProjectResponseTargets {
		byProject[t.ProjectID] = t.ResponseTargetMinutes // the last one wins, as a Map built from a list
	}
	ids := make([]string, 0, len(byProject))
	for id := range byProject {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	targets := []ProjectTarget{}
	for _, id := range ids {
		targets = append(targets, ProjectTarget{ProjectID: id, ResponseTargetMinutes: byProject[id]})
	}
	var limit *int
	if values.AuthorOpenMrLimit != nil {
		n := *values.AuthorOpenMrLimit
		limit = &n
	}
	return AgreementValues{
		ResponseTargetMinutes:   values.ResponseTargetMinutes,
		EscalationBufferMinutes: values.EscalationBufferMinutes,
		DailyReminderCap:        values.DailyReminderCap,
		SparringTicketLimit:     values.SparringTicketLimit,
		SparringHintLines:       values.SparringHintLines,
		OpenReviewLimit:         values.OpenReviewLimit,
		AuthorOpenMrLimit:       limit,
		DigestTime:              values.DigestTime,
		PreWeekendCheckTime:     values.PreWeekendCheckTime,
		ProjectResponseTargets:  targets,
	}
}

// ChangeField is a field of the agreement as a change names it: a value's name, or "projectResponseTarget".
type ChangeField string

// AgreementChange is one value a version changed.
type AgreementChange struct {
	Field     ChangeField `json:"field"`
	ProjectID *string     `json:"projectId"`
	From      *string     `json:"from"`
	To        *string     `json:"to"`
}

func textOf(s string) *string { return &s }

func intText(n *int) *string {
	if n == nil {
		return nil
	}
	return textOf(strconv.Itoa(*n))
}

// AgreementChanges is what a version changes against the one before it, in the order of the screen.
func AgreementChanges(before, after AgreementValues) []AgreementChange {
	changes := []AgreementChange{}
	ints := []struct {
		field   ChangeField
		was, is int
	}{
		{"responseTargetMinutes", before.ResponseTargetMinutes, after.ResponseTargetMinutes},
		{"escalationBufferMinutes", before.EscalationBufferMinutes, after.EscalationBufferMinutes},
		{"dailyReminderCap", before.DailyReminderCap, after.DailyReminderCap},
		{"sparringTicketLimit", before.SparringTicketLimit, after.SparringTicketLimit},
		{"sparringHintLines", before.SparringHintLines, after.SparringHintLines},
		{"openReviewLimit", before.OpenReviewLimit, after.OpenReviewLimit},
	}
	for _, f := range ints {
		if f.was != f.is {
			changes = append(changes, AgreementChange{Field: f.field, From: intText(&f.was), To: intText(&f.is)})
		}
	}
	if !sameInt(before.AuthorOpenMrLimit, after.AuthorOpenMrLimit) {
		changes = append(changes, AgreementChange{Field: "authorOpenMrLimit", From: intText(before.AuthorOpenMrLimit), To: intText(after.AuthorOpenMrLimit)})
	}
	for _, f := range []struct {
		field   ChangeField
		was, is string
	}{{"digestTime", before.DigestTime, after.DigestTime}, {"preWeekendCheckTime", before.PreWeekendCheckTime, after.PreWeekendCheckTime}} {
		if f.was != f.is {
			changes = append(changes, AgreementChange{Field: f.field, From: textOf(f.was), To: textOf(f.is)})
		}
	}
	was := map[string]int{}
	for _, t := range before.ProjectResponseTargets {
		was[t.ProjectID] = t.ResponseTargetMinutes
	}
	is := map[string]int{}
	for _, t := range after.ProjectResponseTargets {
		is[t.ProjectID] = t.ResponseTargetMinutes
	}
	ids := []string{}
	seen := map[string]bool{}
	for _, m := range []map[string]int{was, is} {
		for id := range m {
			if !seen[id] {
				seen[id] = true
				ids = append(ids, id)
			}
		}
	}
	sort.Strings(ids)
	for _, id := range ids {
		w, wok := was[id]
		n, nok := is[id]
		if wok != nok || w != n {
			var from, to *int
			if wok {
				from = &w
			}
			if nok {
				to = &n
			}
			changes = append(changes, AgreementChange{Field: "projectResponseTarget", ProjectID: textOf(id), From: intText(from), To: intText(to)})
		}
	}
	return changes
}

func sameInt(a, b *int) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

// PublishedAgreement is a published version of the agreement.
type PublishedAgreement struct {
	Version     int             `json:"version"`
	PublishedAt string          `json:"publishedAt"`
	Values      AgreementValues `json:"values"`
}

// AgreementAt is UC-03 step 4: the version that governs a review is the latest one published at
// or before the moment the review was requested. Nil when none was, or when no review was requested yet.
func AgreementAt(versions []PublishedAgreement, requestedAt *string) *PublishedAgreement {
	if requestedAt == nil {
		return nil
	}
	var found *PublishedAgreement
	for i := range versions {
		v := &versions[i]
		if v.PublishedAt <= *requestedAt && (found == nil || v.Version > found.Version) {
			found = v
		}
	}
	return found
}

// ReviewRequestedAt is the start of the MR's first wait for a reviewer or for a review: the moment
// its review was requested. Nil when none was yet. (Legacy roster/agreement.ts, pure.)
func ReviewRequestedAt(mr *MergeRequestDoc) *string {
	return reviewRequestedAt(mr.Timeline)
}

func reviewRequestedAt(intervals []timeline.TimelineInterval) *string {
	for _, i := range intervals {
		if i.State == timeline.StateNeedsReviewer || i.State == timeline.StateWaitingForReview {
			at := i.StartedAt
			return &at
		}
	}
	return nil
}

// ResponseTargetFor is UC-03 A2: a project's own response target, else the team's.
func ResponseTargetFor(values AgreementValues, projectID string) int {
	for _, t := range values.ProjectResponseTargets {
		if t.ProjectID == projectID {
			return t.ResponseTargetMinutes
		}
	}
	return values.ResponseTargetMinutes
}

// PreviewDays is the length of the preview's window.
const PreviewDays = 30

// MinReviewsForPreview: below this many reviews the preview gives no share: a handful of reviews says little.
const MinReviewsForPreview = 20

// PastReview is a review of the last 30 days that got a first response.
type PastReview struct {
	ProjectID            string `json:"projectId"`
	RequestedAt          string `json:"requestedAt"`
	FirstResponseMinutes int    `json:"firstResponseMinutes"`
}

// AgreementPreview is the effect of the values against the last 30 days (UC-03 step 2). Team numbers only.
type AgreementPreview struct {
	Reviews            int      `json:"reviews"`
	EnoughHistory      bool     `json:"enoughHistory"`
	ShareMet           *float64 `json:"shareMet"`
	ShareMetNow        *float64 `json:"shareMetNow"`
	RemindersPerDay    *float64 `json:"remindersPerDay"`
	RemindersPerDayNow *float64 `json:"remindersPerDayNow"`
	NobodyEligible     *string  `json:"nobodyEligible"`
}

// PreviewContext is what the preview reads besides the values.
type PreviewContext struct {
	Now           time.Time
	Holidays      []string
	ActiveMembers int
}

// previewWindow is the 30 Bern calendar days before today: the moment they start, and how many of them are team working days.
func previewWindow(now time.Time, holidays []string) (string, int) {
	today := clock.LocalDateOf(clock.BaltoZone, now.UnixMilli())
	workingDays := 0
	for back := 1; back <= PreviewDays; back++ {
		day := clock.AddDays(today, -back)
		weekday := clock.WeekdayOf(day)
		if weekday != clock.Sat && weekday != clock.Sun && !slices.Contains(holidays, clock.FormatLocalDate(day)) {
			workingDays++
		}
	}
	since := clock.InstantOfMs(clock.LocalToUtcMs(clock.BaltoZone, clock.AddDays(today, -PreviewDays), 0))
	return since, workingDays
}

// jsRound rounds as JavaScript's Math.round: halves go up.
func jsRound(x float64) float64 { return math.Floor(x + 0.5) }

func effectOf(values AgreementValues, reviews []PastReview, workingDays, activeMembers int) (shareMet, remindersPerDay float64) {
	met := 0
	reminders := 0
	for _, review := range reviews {
		target := ResponseTargetFor(values, review.ProjectID)
		if review.FirstResponseMinutes <= target {
			met++
		} else {
			reminders++ // UC-09 step 2: one reminder to the holder at the target
			if review.FirstResponseMinutes > target+values.EscalationBufferMinutes {
				reminders++ // step 3: the offer to the author
			}
		}
	}
	// Nobody receives more than the cap on a day, so the team cannot receive more than the cap for each member.
	perDay := 0.0
	if workingDays > 0 {
		perDay = float64(reminders) / float64(workingDays)
	}
	perDay = math.Min(perDay, float64(values.DailyReminderCap*activeMembers))
	return jsRound(float64(met)/float64(len(reviews))*100) / 100, jsRound(perDay*10) / 10
}

// PreviewAgreement is UC-03 step 2: what the values would have meant for the reviews of the last
// 30 days, beside the same numbers for the published version. A review counts when it got a first response.
func PreviewAgreement(values AgreementValues, published *AgreementValues, history []PastReview, context PreviewContext) AgreementPreview {
	since, workingDays := previewWindow(context.Now, context.Holidays)
	nowISO := clock.ToInstant(context.Now)
	reviews := []PastReview{}
	for _, r := range history {
		if r.RequestedAt >= since && r.RequestedAt <= nowISO {
			reviews = append(reviews, r)
		}
	}
	enough := len(reviews) >= MinReviewsForPreview
	preview := AgreementPreview{Reviews: len(reviews), EnoughHistory: enough}
	if enough {
		share, perDay := effectOf(values, reviews, workingDays, context.ActiveMembers)
		preview.ShareMet, preview.RemindersPerDay = &share, &perDay
		if published != nil {
			shareNow, perDayNow := effectOf(*published, reviews, workingDays, context.ActiveMembers)
			preview.ShareMetNow, preview.RemindersPerDayNow = &shareNow, &perDayNow
		}
	}
	if n := NobodyEligible(values); n != nil {
		preview.NobodyEligible = &n.Message
	}
	return preview
}
