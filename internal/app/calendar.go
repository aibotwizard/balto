package app

// The calendar (UC-12): each member's working days and hours, time off, review windows and the
// team's holidays. It owns whether a person is working (C3 rule 8) and builds the working-hours
// data the pure clock receives (decision D16). The reason for time off goes to its owner only.
// Legacy core/calendar/calendar.ts.

import (
	"context"
	"fmt"
	"math"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"balto/internal/domain/clock"
	"balto/internal/domain/core"
	"balto/internal/platform"
	"balto/internal/store"
)

const (
	MaxReviewWindows = 6
	// capacityConfirmDays: UC-12 E3, At capacity for longer than this many working days asks for a confirmation.
	capacityConfirmDays = 5
	// maxEntryDays: an entry longer than a year is refused, so a typing mistake cannot take someone out for decades.
	maxEntryDays = 366
	// attentionDays: Attention lists the days in this many calendar days ahead on which a project has nobody to review.
	attentionDays = 14
)

var weekdayOrder = []clock.Weekday{clock.Mon, clock.Tue, clock.Wed, clock.Thu, clock.Fri, clock.Sat, clock.Sun}

// CalendarData is a team's calendar: members, time off and holidays (by day).
type CalendarData struct {
	Members  []core.MemberDoc
	TimeOff  []core.TimeOffDoc
	Holidays []core.TeamHolidayDoc
}

// LoadCalendar reads a team's calendar. members nil: they are read too.
func LoadCalendar(ctx context.Context, d *Deps, teamID string, members []core.MemberDoc) (CalendarData, error) {
	if members == nil {
		var err error
		if members, err = store.Query[core.MemberDoc](ctx, d.Store, core.CMembers, []store.Filter{store.F("teamId", store.Eq, teamID)}); err != nil {
			return CalendarData{}, err
		}
	}
	timeOff, err := store.Query[core.TimeOffDoc](ctx, d.Store, core.CTimeOff, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		return CalendarData{}, err
	}
	holidays, err := store.Query[core.TeamHolidayDoc](ctx, d.Store, core.CTeamHolidays, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		return CalendarData{}, err
	}
	sort.SliceStable(holidays, func(i, j int) bool { return holidays[i].Day < holidays[j].Day })
	return CalendarData{Members: members, TimeOff: timeOff, Holidays: holidays}, nil
}

// WorkingHoursOf is one member's working hours as the clock reads them. member may be nil:
// someone Balto does not know works the default pattern.
func WorkingHoursOf(member *core.MemberDoc, data CalendarData, memberID string) clock.WorkingHours {
	id := memberID
	if id == "" && member != nil {
		id = member.ID
	}
	hours := clock.WorkingHours{Pattern: clock.DefaultPattern, EarlierPatterns: []clock.EarlierPattern{}, TimeOff: []clock.TimeRange{}, TeamHolidays: []string{}, ReviewWindows: []string{}}
	if member != nil {
		if member.WorkingPattern != nil {
			hours.Pattern = *member.WorkingPattern
		}
		if member.EarlierPatterns != nil {
			hours.EarlierPatterns = member.EarlierPatterns
		}
		if member.ReviewWindows != nil {
			hours.ReviewWindows = member.ReviewWindows
		}
	}
	for _, t := range data.TimeOff {
		if t.MemberID == id {
			hours.TimeOff = append(hours.TimeOff, clock.TimeRange{StartsAt: t.StartsAt, EndsAt: t.EndsAt})
		}
	}
	for _, h := range data.Holidays {
		hours.TeamHolidays = append(hours.TeamHolidays, h.Day)
	}
	return hours
}

// HoursLookup is the lookup the clock and the timeline engine receive.
func HoursLookup(data CalendarData) clock.WorkingHoursLookup {
	byID := map[string]*core.MemberDoc{}
	for i := range data.Members {
		byID[data.Members[i].ID] = &data.Members[i]
	}
	return func(memberID string) clock.WorkingHours { return WorkingHoursOf(byID[memberID], data, memberID) }
}

func withoutTimeOff(h clock.WorkingHours) clock.WorkingHours {
	h.TimeOff = []clock.TimeRange{}
	return h
}

func clockOf(hours clock.WorkingHours) clock.WorkingClock {
	return clock.CreateWorkingClock(func(string) clock.WorkingHours { return hours })
}

func eligibleIn(project *core.ProjectDoc, data CalendarData) []*core.MemberDoc {
	out := []*core.MemberDoc{}
	for i := range data.Members {
		m := &data.Members[i]
		if m.Status == core.MemberActive && m.GitlabUsername != nil && slices.Contains(m.ProjectIDs, project.ID) {
			out = append(out, m)
		}
	}
	return out
}

// reviewersOn: can review on a day: active, allocated to the project, known in GitLab, and working at least part of it.
func reviewersOn(project *core.ProjectDoc, day string, data CalendarData, hoursFor func(*core.MemberDoc) clock.WorkingHours) int {
	n := 0
	for _, m := range eligibleIn(project, data) {
		if core.CanWorkOn(hoursFor(m), day) {
			n++
		}
	}
	return n
}

func daysFrom(from string, count int) []string {
	out := []string{}
	for day, i := from, 0; i < count; i, day = i+1, core.NextDay(day, 1) {
		out = append(out, day)
	}
	return out
}

func isLocalDate(s string) bool {
	_, ok := clock.ParseLocalDate(s)
	return ok
}

func isLocalTime(s string) bool {
	_, ok := clock.ParseLocalTime(s)
	return ok
}

// --------------------------------------------------------------------------- views

// DayCellView is the DayCell schema.
type DayCellView struct {
	Day string `json:"day"`
	core.DayCell
	HolidayName string `json:"holidayName,omitempty"`
}

func cellView(hours clock.WorkingHours, day string, data CalendarData) DayCellView {
	cell := core.DayCellOf(hours, day)
	view := DayCellView{Day: day, DayCell: cell}
	if cell.Kind == core.DayHoliday {
		for _, h := range data.Holidays {
			if h.Day == day && h.Name != "" {
				view.HolidayName = h.Name
				break
			}
		}
	}
	return view
}

// TimeOffEntryView is the TimeOffEntry schema: the owner's view of an entry. The private note is
// in it, so it is never given to anyone else.
type TimeOffEntryView struct {
	ID          string  `json:"id"`
	StartsAt    string  `json:"startsAt"`
	EndsAt      string  `json:"endsAt"`
	StartDate   string  `json:"startDate"`
	EndDate     string  `json:"endDate"`
	StartTime   *string `json:"startTime"`
	EndTime     *string `json:"endTime"`
	WorkingDays int     `json:"workingDays"`
	PrivateNote *string `json:"privateNote"`
}

func entryView(entry *core.TimeOffDoc, hours clock.WorkingHours) TimeOffEntryView {
	r := core.Range{StartsAt: entry.StartsAt, EndsAt: entry.EndsAt}
	desc := core.DescribeTimeOff(r)
	return TimeOffEntryView{
		ID: entry.ID, StartsAt: entry.StartsAt, EndsAt: entry.EndsAt,
		StartDate: desc.StartDate, EndDate: desc.EndDate, StartTime: desc.StartTime, EndTime: desc.EndTime,
		WorkingDays: core.WorkingDaysCovered(withoutTimeOff(hours), r), PrivateNote: entry.PrivateNote,
	}
}

// DateSpan is a first and last day.
type DateSpan struct {
	StartDate string `json:"startDate"`
	EndDate   string `json:"endDate"`
}

// AvailabilityView is the Availability schema: Available, At capacity, or Away. Away comes from
// the calendar: time off or a day not worked (C4, Availability).
type AvailabilityView struct {
	Kind             string      `json:"kind"` // available | at_capacity | away
	AtCapacitySince  *string     `json:"atCapacitySince"`
	AwayUntil        *string     `json:"awayUntil"`
	BackAt           *string     `json:"backAt"`
	CurrentTimeOffID *string     `json:"currentTimeOffId"`
	Today            DayCellView `json:"today"`
	NextTimeOff      *DateSpan   `json:"nextTimeOff"`
	ConfirmCapacity  bool        `json:"confirmCapacity"`
}

func ownTimeOff(member *core.MemberDoc, data CalendarData) []core.TimeOffDoc {
	own := []core.TimeOffDoc{}
	for _, t := range data.TimeOff {
		if t.MemberID == member.ID {
			own = append(own, t)
		}
	}
	sort.SliceStable(own, func(i, j int) bool { return own[i].StartsAt < own[j].StartsAt })
	return own
}

func nonEmpty(s *string) *string {
	if s == nil || *s == "" {
		return nil
	}
	return s
}

// AvailabilityOf is legacy availabilityOf.
func AvailabilityOf(member *core.MemberDoc, data CalendarData, now time.Time) AvailabilityView {
	at := iso(now)
	hours := WorkingHoursOf(member, data, "")
	c := clockOf(hours)
	today := core.LocalDateOfInstant(at)
	own := ownTimeOff(member, data)
	var current, next *core.TimeOffDoc
	for i := range own {
		if current == nil && own[i].StartsAt <= at && at < own[i].EndsAt {
			current = &own[i]
		}
		if next == nil && own[i].StartsAt > at {
			next = &own[i]
		}
	}
	since := nonEmpty(member.AtCapacitySince)
	confirmedAt := nonEmpty(member.AtCapacityConfirmedAt)
	if confirmedAt == nil {
		confirmedAt = since
	}
	view := AvailabilityView{
		AtCapacitySince: since,
		Today:           cellView(hours, today, data),
		ConfirmCapacity: since != nil && confirmedAt != nil && core.WorkingDaysSince(hours, *confirmedAt, at) > capacityConfirmDays,
	}
	if next != nil {
		desc := core.DescribeTimeOff(core.Range{StartsAt: next.StartsAt, EndsAt: next.EndsAt})
		view.NextTimeOff = &DateSpan{StartDate: desc.StartDate, EndDate: desc.EndDate}
	}
	working := c.IsWorkingAt("me", at)
	todayCell := core.DayCellOf(hours, today)
	offToday := todayCell.Kind == core.DayTimeOff || todayCell.Kind == core.DayHoliday || todayCell.Kind == core.DayNotWorking
	if current != nil || (!working && offToday) {
		from := at
		if current != nil {
			from = current.EndsAt
		}
		back := c.NextDeliveryMoment("me", from, true)
		var backAt *string
		if back != clock.FarFuture {
			backAt = &back
		}
		view.Kind = "away"
		view.BackAt = backAt
		// The last day away is the day before the first day back.
		if current != nil {
			end := core.DescribeTimeOff(core.Range{StartsAt: current.StartsAt, EndsAt: current.EndsAt}).EndDate
			view.AwayUntil = &end
			view.CurrentTimeOffID = &current.ID
		} else if backAt != nil {
			until := core.NextDay(core.LocalDateOfInstant(*backAt), -1)
			view.AwayUntil = &until
		}
		return view
	}
	view.Kind = "available"
	if since != nil {
		view.Kind = "at_capacity"
	}
	return view
}

// ReviewAvailability is what the reviewer rule needs to know of one member's calendar at a moment (C4 section 3, `Candidate`).
type ReviewAvailability struct {
	WorkingNow bool
	// OffUntil is set while on time off or a day not worked: when they are back. FarFuture when never.
	OffUntil *string
	// WorkingMinutesBeforeNextTimeOff is from now to the start of the next time off. +Inf when none is planned.
	WorkingMinutesBeforeNextTimeOff float64
	// FiveWorkingDaysFrom is the first of the member's last five working days, today included, at most two weeks back.
	FiveWorkingDaysFrom string
	Today               string
}

// ReviewAvailabilityOf is legacy reviewAvailability.
func ReviewAvailabilityOf(member *core.MemberDoc, data CalendarData, now time.Time) ReviewAvailability {
	at := iso(now)
	hours := WorkingHoursOf(member, data, "")
	c := clockOf(hours)
	state := AvailabilityOf(member, data, now)
	var next *core.TimeOffDoc
	for _, t := range ownTimeOff(member, data) {
		if t.StartsAt > at {
			next = &t
			break
		}
	}
	today := core.LocalDateOfInstant(at)
	from := today
	for day, found, i := today, 0, 0; i < LoadWindowDays && found < 5; i, day = i+1, core.NextDay(day, -1) {
		from = day
		if core.IsScheduledDay(hours, day) {
			found++
		}
	}
	out := ReviewAvailability{WorkingNow: c.IsWorkingAt("me", at), WorkingMinutesBeforeNextTimeOff: math.Inf(1), FiveWorkingDaysFrom: from, Today: today}
	if state.Kind == "away" {
		back := clock.FarFuture
		if state.BackAt != nil {
			back = *state.BackAt
		}
		out.OffUntil = &back
	}
	if next != nil {
		out.WorkingMinutesBeforeNextTimeOff = c.WorkingMinutesBetween("me", at, next.StartsAt)
	}
	return out
}

// Holiday is the Holiday schema.
type Holiday struct {
	Day  string `json:"day"`
	Name string `json:"name"`
}

// HolidayList is the HolidayList schema.
type HolidayList struct {
	Holidays []Holiday `json:"holidays"`
}

// MyCalendarView is the MyCalendar schema.
type MyCalendarView struct {
	Pattern          clock.WorkingPattern `json:"pattern"`
	ReviewWindows    []string             `json:"reviewWindows"`
	MaxReviewWindows int                  `json:"maxReviewWindows"`
	TimeOff          []TimeOffEntryView   `json:"timeOff"`
	Holidays         []Holiday            `json:"holidays"`
	Days             []DayCellView        `json:"days"`
	EarliestStart    string               `json:"earliestStart"`
	Availability     AvailabilityView     `json:"availability"`
}

// ParsePeriod reads the from and days of a query; defaults when empty.
func ParsePeriod(from, count, today string, defaultDays, maxDays int) (string, int, error) {
	start := from
	if start == "" {
		start = today
	}
	if !isLocalDate(start) {
		return "", 0, core.Refuse(400, "invalid_request", "from must be a date, YYYY-MM-DD.").WithField("from")
	}
	n := defaultDays
	if count != "" {
		f, err := strconv.ParseFloat(strings.TrimSpace(count), 64)
		if err != nil || f != math.Trunc(f) || f < 1 || f > float64(maxDays) {
			return "", 0, core.Refuse(400, "invalid_request", fmt.Sprintf("days must be between 1 and %d.", maxDays)).WithField("days")
		}
		n = int(f)
	}
	return start, n, nil
}

func recentHolidays(data CalendarData, today string) []Holiday {
	out := []Holiday{}
	from := core.NextDay(today, -31)
	for _, h := range data.Holidays {
		if h.Day >= from {
			out = append(out, Holiday{Day: h.Day, Name: h.Name})
		}
	}
	return out
}

// MyCalendar is GET /calendar/me.
func MyCalendar(ctx context.Context, d *Deps, member *core.MemberDoc, from, days string) (MyCalendarView, error) {
	data, err := LoadCalendar(ctx, d, member.TeamID, nil)
	if err != nil {
		return MyCalendarView{}, err
	}
	now := d.Now()
	today := core.LocalDateOfInstant(iso(now))
	start, count, err := ParsePeriod(from, days, today, 35, 62)
	if err != nil {
		return MyCalendarView{}, err
	}
	hours := WorkingHoursOf(member, data, "")
	recent := iso(now.Add(-30 * dayDur))
	view := MyCalendarView{
		Pattern: hours.Pattern, ReviewWindows: hours.ReviewWindows, MaxReviewWindows: MaxReviewWindows,
		TimeOff: []TimeOffEntryView{}, Holidays: recentHolidays(data, today), Days: []DayCellView{},
		EarliestStart: core.EarliestBackfillDay(withoutTimeOff(hours), today, 2),
		Availability:  AvailabilityOf(member, data, now),
	}
	for _, t := range ownTimeOff(member, data) {
		if t.EndsAt > recent {
			view.TimeOff = append(view.TimeOff, entryView(&t, hours))
		}
	}
	for _, day := range daysFrom(start, count) {
		view.Days = append(view.Days, cellView(hours, day, data))
	}
	return view, nil
}

// ------------------------------------------------------------------------ schedule

func samePattern(a, b clock.WorkingPattern) bool {
	for _, d := range weekdayOrder {
		x, okA := a[d]
		y, okB := b[d]
		if okA != okB || x.From != y.From || x.To != y.To {
			return false
		}
	}
	return true
}

// Changed is a change returned with the moment from which clocks must be recomputed, or nil.
type Changed[T any] struct {
	Result        T
	RecomputeFrom *string
}

// ScheduleInput is the body of PUT /calendar/me/schedule.
type ScheduleInput struct {
	Pattern       clock.WorkingPattern `json:"pattern"`
	ReviewWindows []string             `json:"reviewWindows"`
}

// SetSchedule is UC-12 step 2, A4: working days, hours and review windows. A changed pattern applies from today.
func SetSchedule(ctx context.Context, d *Deps, member *core.MemberDoc, input ScheduleInput) (Changed[struct{}], error) {
	pattern := clock.WorkingPattern{}
	for _, day := range weekdayOrder {
		hours, ok := input.Pattern[day]
		if !ok {
			continue
		}
		from, okFrom := clock.ParseLocalTime(hours.From)
		to, okTo := clock.ParseLocalTime(hours.To)
		if !okFrom || !okTo {
			return Changed[struct{}]{}, core.Refuse(400, "invalid_time", "Enter times as HH:MM.").WithField("pattern." + string(day))
		}
		if to <= from {
			return Changed[struct{}]{}, core.Refuse(400, "end_before_start", "The end of the working day is before its start.").WithField("pattern." + string(day))
		}
		pattern[day] = clock.DayHours{From: hours.From, To: hours.To}
	}
	if len(pattern) == 0 {
		return Changed[struct{}]{}, core.Refuse(400, "no_working_day", "Choose at least one working day.").WithField("pattern")
	}
	windows := []string{}
	seen := map[string]bool{}
	for _, w := range input.ReviewWindows {
		if !seen[w] {
			seen[w] = true
			windows = append(windows, w)
		}
	}
	sort.Strings(windows)
	if len(windows) > MaxReviewWindows {
		return Changed[struct{}]{}, core.Refuse(400, "too_many_windows", fmt.Sprintf("At most %d review windows.", MaxReviewWindows)).WithField("reviewWindows")
	}

	today := core.LocalDateOfInstant(d.NowISO())
	current := clock.DefaultPattern
	if member.WorkingPattern != nil {
		current = *member.WorkingPattern
	}
	changed := map[string]any{"reviewWindows": windows}
	var recomputeFrom *string
	if !samePattern(current, pattern) {
		earlier := member.EarlierPatterns
		if earlier == nil {
			earlier = []clock.EarlierPattern{}
		}
		// The pattern applies from today. A second change on the same day keeps the entry that ends today.
		if len(earlier) == 0 || earlier[len(earlier)-1].Until != today {
			earlier = append(append([]clock.EarlierPattern{}, earlier...), clock.EarlierPattern{Until: today, Pattern: current})
		}
		changed["earlierPatterns"] = earlier
		changed["workingPattern"] = pattern
		start := core.EntryInstants(core.TimeOffDates{StartDate: today, EndDate: today}).StartsAt
		recomputeFrom = &start
	}
	if err := d.Store.Update(ctx, core.CMembers, member.ID, changed); err != nil {
		return Changed[struct{}]{}, err
	}
	if err := Audit(ctx, d, AuditInput{TeamID: member.TeamID, Target: "member:" + member.ID, Action: "schedule_changed", Cause: "member:" + member.ID, Detail: map[string]any{"patternChanged": recomputeFrom != nil}}); err != nil {
		return Changed[struct{}]{}, err
	}
	if err := TouchTeam(ctx, d, member.TeamID); err != nil {
		return Changed[struct{}]{}, err
	}
	return Changed[struct{}]{RecomputeFrom: recomputeFrom}, nil
}

// ------------------------------------------------------------------------ time off

// TimeOffInput is the body of POST /calendar/time-off and PUT /calendar/time-off/{id}.
type TimeOffInput struct {
	StartDate   string           `json:"startDate"`
	EndDate     string           `json:"endDate"`
	StartTime   *string          `json:"startTime"`
	EndTime     *string          `json:"endTime"`
	PrivateNote Nullable[string] `json:"privateNote"`
}

func (t TimeOffInput) dates() core.TimeOffDates {
	return core.TimeOffDates{StartDate: t.StartDate, EndDate: t.EndDate, StartTime: t.StartTime, EndTime: t.EndTime}
}

func rangeOf(input core.TimeOffDates) (core.Range, error) {
	if !isLocalDate(input.StartDate) {
		return core.Range{}, core.Refuse(400, "invalid_request", "Enter dates as YYYY-MM-DD.").WithField("startDate")
	}
	if !isLocalDate(input.EndDate) {
		return core.Range{}, core.Refuse(400, "invalid_request", "Enter dates as YYYY-MM-DD.").WithField("endDate")
	}
	if input.StartTime != nil && !isLocalTime(*input.StartTime) {
		return core.Range{}, core.Refuse(400, "invalid_time", "Enter times as HH:MM.").WithField("startTime")
	}
	if input.EndTime != nil && !isLocalTime(*input.EndTime) {
		return core.Range{}, core.Refuse(400, "invalid_time", "Enter times as HH:MM.").WithField("endTime")
	}
	r := core.EntryInstants(input)
	// UC-12 E4.
	if r.EndsAt <= r.StartsAt {
		field := "endDate"
		if input.EndTime != nil && *input.EndTime != "" {
			field = "endTime"
		}
		return core.Range{}, core.Refuse(400, "end_before_start", "The end is before the start.").WithField(field)
	}
	if parseISO(r.EndsAt).Sub(parseISO(r.StartsAt)) > maxEntryDays*dayDur {
		return core.Range{}, core.Refuse(400, "too_long", "Time off can be entered for at most one year at a time.").WithField("endDate")
	}
	return r, nil
}

// checkNotTooFarBack is UC-12 A6: time off may reach back over the last two working days, no further.
func checkNotTooFarBack(r core.Range, member *core.MemberDoc, data CalendarData, now time.Time) error {
	hours := withoutTimeOff(WorkingHoursOf(member, data, ""))
	earliest := core.EarliestBackfillDay(hours, core.LocalDateOfInstant(iso(now)), 2)
	if r.StartsAt < core.EntryInstants(core.TimeOffDates{StartDate: earliest, EndDate: earliest}).StartsAt {
		return core.Refuse(400, "too_far_back", "Time off can be added for the last two working days.").WithField("startDate")
	}
	return nil
}

func cleanNote(note *string) *string {
	if note == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*note)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

// SavedTimeOff is the TimeOffSaved schema.
type SavedTimeOff struct {
	Entry      TimeOffEntryView `json:"entry"`
	MergedWith []string         `json:"mergedWith"`
	Recomputed bool             `json:"recomputed"`
}

// saveRange saves a range for a member, merging it with every entry it overlaps or touches (UC-12 E2).
func saveRange(ctx context.Context, d *Deps, member *core.MemberDoc, data CalendarData, r core.Range, note *string, replacing *core.TimeOffDoc) (Changed[SavedTimeOff], error) {
	at := d.NowISO()
	others := []core.TimeOffDoc{}
	entries := []core.TimeOffEntry{}
	for _, t := range data.TimeOff {
		if t.MemberID == member.ID && (replacing == nil || t.ID != replacing.ID) {
			others = append(others, t)
			entries = append(entries, core.TimeOffEntry{ID: t.ID, StartsAt: t.StartsAt, EndsAt: t.EndsAt})
		}
	}
	merged, absorbedIDs := core.MergeTimeOff(entries, r)
	absorbed := []core.TimeOffDoc{}
	for _, t := range others {
		if slices.Contains(absorbedIDs, t.ID) {
			absorbed = append(absorbed, t)
		}
	}
	id := platform.RandomID()
	createdAt := at
	if replacing != nil {
		id = replacing.ID
		createdAt = replacing.CreatedAt
	}
	privateNote := note
	if privateNote == nil && replacing != nil {
		privateNote = replacing.PrivateNote
	}
	if privateNote == nil {
		for _, t := range absorbed {
			if t.PrivateNote != nil && *t.PrivateNote != "" {
				privateNote = t.PrivateNote
				break
			}
		}
	}
	doc := core.TimeOffDoc{TeamID: member.TeamID, MemberID: member.ID, StartsAt: merged.StartsAt, EndsAt: merged.EndsAt, PrivateNote: privateNote, CreatedAt: createdAt, UpdatedAt: at}
	err := d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		if err := tx.Set(ctx, core.CTimeOff, id, doc); err != nil {
			return err
		}
		for _, t := range absorbed {
			if err := tx.Delete(ctx, core.CTimeOff, t.ID); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return Changed[SavedTimeOff]{}, err
	}
	action := "time_off_added"
	if replacing != nil {
		action = "time_off_changed"
	}
	// The reason stays out of the audit log: it is the member's alone.
	if err := Audit(ctx, d, AuditInput{TeamID: member.TeamID, Target: "member:" + member.ID, Action: action, Cause: "member:" + member.ID, Detail: map[string]any{"timeOffId": id, "startsAt": doc.StartsAt, "endsAt": doc.EndsAt, "merged": len(absorbed)}}); err != nil {
		return Changed[SavedTimeOff]{}, err
	}
	if err := TouchTeam(ctx, d, member.TeamID); err != nil {
		return Changed[SavedTimeOff]{}, err
	}
	earliestTouched := r.StartsAt
	if replacing != nil && replacing.StartsAt < earliestTouched {
		earliestTouched = replacing.StartsAt
	}
	var recomputeFrom *string
	if earliestTouched < at {
		recomputeFrom = &earliestTouched
	}
	mergedWith := []string{}
	for _, t := range absorbed {
		mergedWith = append(mergedWith, core.DescribeTimeOff(core.Range{StartsAt: t.StartsAt, EndsAt: t.EndsAt}).StartDate)
	}
	sort.Strings(mergedWith)
	doc.ID = id
	return Changed[SavedTimeOff]{
		Result:        SavedTimeOff{Entry: entryView(&doc, WorkingHoursOf(member, data, "")), MergedWith: mergedWith, Recomputed: recomputeFrom != nil},
		RecomputeFrom: recomputeFrom,
	}, nil
}

// AddTimeOff is UC-12 step 3.
func AddTimeOff(ctx context.Context, d *Deps, member *core.MemberDoc, input TimeOffInput) (Changed[SavedTimeOff], error) {
	r, err := rangeOf(input.dates())
	if err != nil {
		return Changed[SavedTimeOff]{}, err
	}
	data, err := LoadCalendar(ctx, d, member.TeamID, nil)
	if err != nil {
		return Changed[SavedTimeOff]{}, err
	}
	if err := checkNotTooFarBack(r, member, data, d.Now()); err != nil {
		return Changed[SavedTimeOff]{}, err
	}
	return saveRange(ctx, d, member, data, r, cleanNote(input.PrivateNote.Value), nil)
}

func ownEntry(ctx context.Context, d *Deps, member *core.MemberDoc, id string) (*core.TimeOffDoc, error) {
	entry, err := store.Get[core.TimeOffDoc](ctx, d.Store, core.CTimeOff, id)
	if err != nil {
		return nil, err
	}
	// Someone else's entry, in this team or another, is answered as missing.
	if entry == nil || entry.MemberID != member.ID || entry.TeamID != member.TeamID {
		return nil, core.Refuse(404, "not_found", "There is no such time off.")
	}
	return entry, nil
}

// ChangeTimeOff is UC-12 A8: the member can be assigned again from the moment the change is saved.
func ChangeTimeOff(ctx context.Context, d *Deps, member *core.MemberDoc, id string, input TimeOffInput) (Changed[SavedTimeOff], error) {
	entry, err := ownEntry(ctx, d, member, id)
	if err != nil {
		return Changed[SavedTimeOff]{}, err
	}
	r, err := rangeOf(input.dates())
	if err != nil {
		return Changed[SavedTimeOff]{}, err
	}
	data, err := LoadCalendar(ctx, d, member.TeamID, nil)
	if err != nil {
		return Changed[SavedTimeOff]{}, err
	}
	// The part of an entry that already passed may stay; a new start further back is checked like a new entry.
	if r.StartsAt < entry.StartsAt {
		if err := checkNotTooFarBack(r, member, data, d.Now()); err != nil {
			return Changed[SavedTimeOff]{}, err
		}
	}
	note := entry.PrivateNote
	if input.PrivateNote.Set {
		note = cleanNote(input.PrivateNote.Value)
	}
	return saveRange(ctx, d, member, data, r, note, entry)
}

// DeleteTimeOff is UC-12 A8: cancel one's own entry.
func DeleteTimeOff(ctx context.Context, d *Deps, member *core.MemberDoc, id string) (Changed[struct{}], error) {
	entry, err := ownEntry(ctx, d, member, id)
	if err != nil {
		return Changed[struct{}]{}, err
	}
	if err := d.Store.Delete(ctx, core.CTimeOff, id); err != nil {
		return Changed[struct{}]{}, err
	}
	if err := Audit(ctx, d, AuditInput{TeamID: member.TeamID, Target: "member:" + member.ID, Action: "time_off_deleted", Cause: "member:" + member.ID, Detail: map[string]any{"timeOffId": id}}); err != nil {
		return Changed[struct{}]{}, err
	}
	if err := TouchTeam(ctx, d, member.TeamID); err != nil {
		return Changed[struct{}]{}, err
	}
	var recomputeFrom *string
	if entry.StartsAt < d.NowISO() {
		recomputeFrom = &entry.StartsAt
	}
	return Changed[struct{}]{RecomputeFrom: recomputeFrom}, nil
}

// AwayInput is the body of POST /calendar/away.
type AwayInput struct {
	Until       string  `json:"until"`
	PrivateNote *string `json:"privateNote"`
}

// GoAway is UC-12 A2: "Away until" a date. Time off from now to the end of that day.
func GoAway(ctx context.Context, d *Deps, member *core.MemberDoc, input AwayInput) (Changed[SavedTimeOff], error) {
	now := d.NowISO()
	if !isLocalDate(input.Until) {
		return Changed[SavedTimeOff]{}, core.Refuse(400, "invalid_request", "Enter the date as YYYY-MM-DD.").WithField("until")
	}
	if input.Until < core.LocalDateOfInstant(now) {
		return Changed[SavedTimeOff]{}, core.Refuse(400, "end_before_start", "The end is before the start.").WithField("until")
	}
	r := core.Range{StartsAt: now, EndsAt: core.EntryInstants(core.TimeOffDates{StartDate: input.Until, EndDate: input.Until}).EndsAt}
	data, err := LoadCalendar(ctx, d, member.TeamID, nil)
	if err != nil {
		return Changed[SavedTimeOff]{}, err
	}
	return saveRange(ctx, d, member, data, r, cleanNote(input.PrivateNote), nil)
}

// ComeBack is "I am back": ends the time off running now, so the member can be assigned again from now (UC-12 A8).
func ComeBack(ctx context.Context, d *Deps, member *core.MemberDoc) (AvailabilityView, error) {
	now := d.NowISO()
	data, err := LoadCalendar(ctx, d, member.TeamID, nil)
	if err != nil {
		return AvailabilityView{}, err
	}
	for _, t := range data.TimeOff {
		if t.MemberID == member.ID && t.StartsAt <= now && now < t.EndsAt {
			if t.StartsAt == now {
				err = d.Store.Delete(ctx, core.CTimeOff, t.ID)
			} else {
				err = d.Store.Update(ctx, core.CTimeOff, t.ID, map[string]any{"endsAt": now, "updatedAt": now})
			}
			if err != nil {
				return AvailabilityView{}, err
			}
			if err := Audit(ctx, d, AuditInput{TeamID: member.TeamID, Target: "member:" + member.ID, Action: "time_off_ended_early", Cause: "member:" + member.ID, Detail: map[string]any{"timeOffId": t.ID}}); err != nil {
				return AvailabilityView{}, err
			}
			if err := TouchTeam(ctx, d, member.TeamID); err != nil {
				return AvailabilityView{}, err
			}
			break
		}
	}
	fresh, err := LoadCalendar(ctx, d, member.TeamID, nil)
	if err != nil {
		return AvailabilityView{}, err
	}
	return AvailabilityOf(member, fresh, d.Now()), nil
}

// SetCapacity is UC-12 A3, E3. Setting At capacity again confirms it.
func SetCapacity(ctx context.Context, d *Deps, member *core.MemberDoc, atCapacity bool) (AvailabilityView, error) {
	now := d.NowISO()
	after := *member
	if atCapacity {
		if nonEmpty(after.AtCapacitySince) == nil {
			after.AtCapacitySince = &now
		}
		after.AtCapacityConfirmedAt = &now
	} else {
		after.AtCapacitySince = nil
		after.AtCapacityConfirmedAt = nil
	}
	if err := d.Store.Update(ctx, core.CMembers, member.ID, map[string]any{"atCapacitySince": after.AtCapacitySince, "atCapacityConfirmedAt": after.AtCapacityConfirmedAt}); err != nil {
		return AvailabilityView{}, err
	}
	action := "available"
	if atCapacity {
		action = "at_capacity"
	}
	if err := Audit(ctx, d, AuditInput{TeamID: member.TeamID, Target: "member:" + member.ID, Action: action, Cause: "member:" + member.ID}); err != nil {
		return AvailabilityView{}, err
	}
	if err := TouchTeam(ctx, d, member.TeamID); err != nil {
		return AvailabilityView{}, err
	}
	data, err := LoadCalendar(ctx, d, member.TeamID, nil)
	if err != nil {
		return AvailabilityView{}, err
	}
	return AvailabilityOf(&after, data, d.Now()), nil
}

// Availability is GET /calendar/availability.
func Availability(ctx context.Context, d *Deps, member *core.MemberDoc) (AvailabilityView, error) {
	data, err := LoadCalendar(ctx, d, member.TeamID, nil)
	if err != nil {
		return AvailabilityView{}, err
	}
	return AvailabilityOf(member, data, d.Now()), nil
}

// ------------------------------------------------------------------------- effect

// ThinCover is a day on which a project has fewer than two people who can review.
type ThinCover struct {
	ProjectID   string `json:"projectId"`
	ProjectName string `json:"projectName"`
	Day         string `json:"day"`
	Reviewers   int    `json:"reviewers"`
}

// TimeOffEffect is UC-12 step 4, E1: what an entry would affect. The route turns the held reviews into MR summaries.
type TimeOffEffect struct {
	WorkingDays     int
	BackAt          *string
	Backfill        bool
	MergesWith      []string
	HeldReviews     []core.MergeRequestDoc
	SparringTickets []string
	ThinCover       []ThinCover
}

// TimeOffPreviewInput is the body of POST /calendar/time-off/preview.
type TimeOffPreviewInput struct {
	StartDate string  `json:"startDate"`
	EndDate   string  `json:"endDate"`
	StartTime *string `json:"startTime"`
	EndTime   *string `json:"endTime"`
	Replacing *string `json:"replacing"`
	FromNow   bool    `json:"fromNow"`
}

// PreviewTimeOff is what an entry would affect. Saves nothing.
func PreviewTimeOff(ctx context.Context, d *Deps, member *core.MemberDoc, input TimeOffPreviewInput) (TimeOffEffect, error) {
	whole, err := rangeOf(core.TimeOffDates{StartDate: input.StartDate, EndDate: input.EndDate, StartTime: input.StartTime, EndTime: input.EndTime})
	if err != nil {
		return TimeOffEffect{}, err
	}
	// Away now starts at this moment, as GoAway saves it.
	now := d.NowISO()
	r := whole
	if input.FromNow && whole.StartsAt < now && now < whole.EndsAt {
		r.StartsAt = now
	}
	data, err := LoadCalendar(ctx, d, member.TeamID, nil)
	if err != nil {
		return TimeOffEffect{}, err
	}
	projects, err := store.Query[core.ProjectDoc](ctx, d.Store, core.CProjects, []store.Filter{store.F("teamId", store.Eq, member.TeamID)})
	if err != nil {
		return TimeOffEffect{}, err
	}
	open, err := TeamOpenMergeRequests(ctx, d, member.TeamID)
	if err != nil {
		return TimeOffEffect{}, err
	}
	replacing := ""
	if input.Replacing != nil {
		replacing = *input.Replacing
	}
	// The calendar as it would be with this entry saved.
	after := CalendarData{Members: data.Members, Holidays: data.Holidays}
	others := []core.TimeOffDoc{}
	for _, t := range data.TimeOff {
		if t.ID != replacing {
			after.TimeOff = append(after.TimeOff, t)
			if t.MemberID == member.ID {
				others = append(others, t)
			}
		}
	}
	after.TimeOff = append(after.TimeOff, core.TimeOffDoc{ID: "(preview)", TeamID: member.TeamID, MemberID: member.ID, StartsAt: r.StartsAt, EndsAt: r.EndsAt})
	hoursAfter := func(m *core.MemberDoc) clock.WorkingHours { return WorkingHoursOf(m, after, "") }
	scheduled := withoutTimeOff(WorkingHoursOf(member, data, ""))

	thinCover := []ThinCover{}
	// The days the member would otherwise work. On other days the entry changes nobody's cover.
	touched := []string{}
	desc := core.DescribeTimeOff(r)
	for day := desc.StartDate; day <= desc.EndDate && len(touched) < 62; day = core.NextDay(day, 1) {
		if core.IsScheduledDay(scheduled, day) {
			touched = append(touched, day)
		}
	}
	for i := range projects {
		project := &projects[i]
		if project.ArchivedAt != nil || !slices.Contains(member.ProjectIDs, project.ID) {
			continue
		}
		for _, day := range touched {
			if n := reviewersOn(project, day, after, hoursAfter); n < 2 {
				thinCover = append(thinCover, ThinCover{ProjectID: project.ID, ProjectName: project.Name, Day: day, Reviewers: n})
			}
		}
	}
	back := clockOf(hoursAfter(member)).NextDeliveryMoment("me", r.EndsAt, true)
	var backAt *string
	if back != clock.FarFuture {
		backAt = &back
	}
	mergesWith := []string{}
	for _, t := range others {
		if _, absorbed := core.MergeTimeOff([]core.TimeOffEntry{{ID: t.ID, StartsAt: t.StartsAt, EndsAt: t.EndsAt}}, r); len(absorbed) > 0 {
			mergesWith = append(mergesWith, core.DescribeTimeOff(core.Range{StartsAt: t.StartsAt, EndsAt: t.EndsAt}).StartDate)
		}
	}
	sort.Strings(mergesWith)
	held := []core.MergeRequestDoc{}
	for _, mr := range open {
		if mr.State == nil || mr.Holder == nil || mr.Holder.Kind != "reviewers" {
			continue
		}
		for _, p := range mr.Holder.People {
			if p.MemberID != nil && *p.MemberID == member.ID {
				held = append(held, mr)
				break
			}
		}
	}
	return TimeOffEffect{
		WorkingDays: core.WorkingDaysCovered(scheduled, r),
		BackAt:      backAt,
		Backfill:    r.StartsAt < now,
		MergesWith:  mergesWith,
		HeldReviews: held,
		// Review plans arrive with UC-22; until then nobody is a sparring partner.
		SparringTickets: []string{},
		ThinCover:       thinCover,
	}, nil
}

// --------------------------------------------------------------------------- team

// TeamCalendarPerson is one row of the team calendar.
type TeamCalendarPerson struct {
	MemberID string        `json:"memberId"`
	Name     string        `json:"name"`
	IsMe     bool          `json:"isMe"`
	Cells    []DayCellView `json:"cells"`
}

// TeamCalendarProject is one project's cover.
type TeamCalendarProject struct {
	ProjectID    string `json:"projectId"`
	Name         string `json:"name"`
	Reviewers    []int  `json:"reviewers"`
	FewReviewers []bool `json:"fewReviewers"`
}

// TeamCalendarView is the TeamCalendar schema.
type TeamCalendarView struct {
	Days     []string              `json:"days"`
	People   []TeamCalendarPerson  `json:"people"`
	Projects []TeamCalendarProject `json:"projects"`
	Holidays []Holiday             `json:"holidays"`
}

// TeamCalendar is UC-12 step 6: who is off on which day, per project, as dates only. Never a
// reason. projectIDs nil: every project.
func TeamCalendar(ctx context.Context, d *Deps, viewer *core.MemberDoc, from, days string, projectIDs []string) (TeamCalendarView, error) {
	data, err := LoadCalendar(ctx, d, viewer.TeamID, nil)
	if err != nil {
		return TeamCalendarView{}, err
	}
	allProjects, err := store.Query[core.ProjectDoc](ctx, d.Store, core.CProjects, []store.Filter{store.F("teamId", store.Eq, viewer.TeamID)})
	if err != nil {
		return TeamCalendarView{}, err
	}
	today := core.LocalDateOfInstant(d.NowISO())
	start, count, err := ParsePeriod(from, days, today, 14, 31)
	if err != nil {
		return TeamCalendarView{}, err
	}
	projects := []core.ProjectDoc{}
	for _, p := range allProjects {
		if p.ArchivedAt == nil && (projectIDs == nil || slices.Contains(projectIDs, p.ID)) {
			projects = append(projects, p)
		}
	}
	sort.SliceStable(projects, func(i, j int) bool { return localeLess(projects[i].Name, projects[j].Name) })
	people := []*core.MemberDoc{}
	for i := range data.Members {
		m := &data.Members[i]
		if m.Status != core.MemberActive {
			continue
		}
		in := projectIDs == nil
		for _, id := range m.ProjectIDs {
			in = in || slices.Contains(projectIDs, id)
		}
		if in {
			people = append(people, m)
		}
	}
	sort.SliceStable(people, func(i, j int) bool { return localeLess(fullName(people[i]), fullName(people[j])) })
	hoursFor := func(m *core.MemberDoc) clock.WorkingHours { return WorkingHoursOf(m, data, "") }
	// Days that nobody shown works by pattern (a weekend) are left out. Team holidays stay, marked.
	shown := []string{}
	for _, day := range daysFrom(start, count) {
		for _, m := range people {
			h := hoursFor(m)
			h.TeamHolidays = []string{}
			if core.IsScheduledDay(h, day) {
				shown = append(shown, day)
				break
			}
		}
	}
	view := TeamCalendarView{Days: shown, People: []TeamCalendarPerson{}, Projects: []TeamCalendarProject{}, Holidays: recentHolidays(data, today)}
	for _, m := range people {
		// Dates and hours only: the reason stays with its owner (constitution article 5).
		cells := []DayCellView{}
		for _, day := range shown {
			cells = append(cells, cellView(hoursFor(m), day, data))
		}
		view.People = append(view.People, TeamCalendarPerson{MemberID: m.ID, Name: fullName(m), IsMe: m.ID == viewer.ID, Cells: cells})
	}
	holidays := map[string]bool{}
	for _, h := range data.Holidays {
		holidays[h.Day] = true
	}
	for i := range projects {
		p := &projects[i]
		row := TeamCalendarProject{ProjectID: p.ID, Name: p.Name, Reviewers: []int{}, FewReviewers: []bool{}}
		for _, day := range shown {
			n := reviewersOn(p, day, data, hoursFor)
			row.Reviewers = append(row.Reviewers, n)
			row.FewReviewers = append(row.FewReviewers, !holidays[day] && n < 2)
		}
		view.Projects = append(view.Projects, row)
	}
	return view, nil
}

// NobodyToReview is UC-12 E1: days ahead on which a project has nobody who can review, though someone would normally work.
func NobodyToReview(data CalendarData, projects []core.ProjectDoc, now time.Time) []ThinCover {
	today := core.LocalDateOfInstant(iso(now))
	out := []ThinCover{}
	for i := range projects {
		project := &projects[i]
		if project.ArchivedAt != nil {
			continue
		}
		eligible := eligibleIn(project, data)
		for _, day := range daysFrom(today, attentionDays) {
			scheduled, can := false, false
			for _, m := range eligible {
				h := WorkingHoursOf(m, data, "")
				scheduled = scheduled || core.IsScheduledDay(withoutTimeOff(h), day)
				can = can || core.CanWorkOn(h, day)
			}
			if scheduled && !can {
				out = append(out, ThinCover{ProjectID: project.ID, ProjectName: project.Name, Day: day, Reviewers: 0})
			}
		}
	}
	return out
}

// ------------------------------------------------------------------------ holidays

func holidayID(teamID, day string) string { return teamID + "_" + day }

func holidayList(ctx context.Context, d *Deps, teamID string) (HolidayList, error) {
	data, err := LoadCalendar(ctx, d, teamID, []core.MemberDoc{})
	if err != nil {
		return HolidayList{}, err
	}
	out := HolidayList{Holidays: []Holiday{}}
	for _, h := range data.Holidays {
		out.Holidays = append(out.Holidays, Holiday{Day: h.Day, Name: h.Name})
	}
	return out, nil
}

// SetHoliday is UC-12 A5: clocks pause for everyone and nobody is assigned.
func SetHoliday(ctx context.Context, d *Deps, admin *core.MemberDoc, day, name string) (Changed[HolidayList], error) {
	if err := RequireAdmin(admin); err != nil {
		return Changed[HolidayList]{}, err
	}
	if !isLocalDate(day) {
		return Changed[HolidayList]{}, core.Refuse(400, "invalid_request", "Enter the date as YYYY-MM-DD.").WithField("day")
	}
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return Changed[HolidayList]{}, core.Refuse(400, "name_missing", "Name the holiday.").WithField("name")
	}
	id := holidayID(admin.TeamID, day)
	existing, err := store.Get[core.TeamHolidayDoc](ctx, d.Store, core.CTeamHolidays, id)
	if err != nil {
		return Changed[HolidayList]{}, err
	}
	doc := core.TeamHolidayDoc{TeamID: admin.TeamID, Day: day, Name: trimmed, AddedBy: admin.ID, CreatedAt: d.NowISO()}
	if existing != nil {
		doc.AddedBy, doc.CreatedAt = existing.AddedBy, existing.CreatedAt
	}
	if err := d.Store.Set(ctx, core.CTeamHolidays, id, doc); err != nil {
		return Changed[HolidayList]{}, err
	}
	if err := Audit(ctx, d, AuditInput{TeamID: admin.TeamID, Target: "team:" + admin.TeamID, Action: "holiday_set", Cause: "member:" + admin.ID, Detail: map[string]any{"day": day}}); err != nil {
		return Changed[HolidayList]{}, err
	}
	if err := TouchTeam(ctx, d, admin.TeamID); err != nil {
		return Changed[HolidayList]{}, err
	}
	list, err := holidayList(ctx, d, admin.TeamID)
	if err != nil {
		return Changed[HolidayList]{}, err
	}
	start := core.EntryInstants(core.TimeOffDates{StartDate: day, EndDate: day}).StartsAt
	var recomputeFrom *string
	if existing == nil && start < d.NowISO() {
		recomputeFrom = &start
	}
	return Changed[HolidayList]{Result: list, RecomputeFrom: recomputeFrom}, nil
}

// DeleteHoliday removes a team holiday (admins only).
func DeleteHoliday(ctx context.Context, d *Deps, admin *core.MemberDoc, day string) (Changed[HolidayList], error) {
	if err := RequireAdmin(admin); err != nil {
		return Changed[HolidayList]{}, err
	}
	id := holidayID(admin.TeamID, day)
	existing, err := store.Get[core.TeamHolidayDoc](ctx, d.Store, core.CTeamHolidays, id)
	if err != nil {
		return Changed[HolidayList]{}, err
	}
	if existing != nil {
		if err := d.Store.Delete(ctx, core.CTeamHolidays, id); err != nil {
			return Changed[HolidayList]{}, err
		}
		if err := Audit(ctx, d, AuditInput{TeamID: admin.TeamID, Target: "team:" + admin.TeamID, Action: "holiday_deleted", Cause: "member:" + admin.ID, Detail: map[string]any{"day": day}}); err != nil {
			return Changed[HolidayList]{}, err
		}
		if err := TouchTeam(ctx, d, admin.TeamID); err != nil {
			return Changed[HolidayList]{}, err
		}
	}
	list, err := holidayList(ctx, d, admin.TeamID)
	if err != nil {
		return Changed[HolidayList]{}, err
	}
	var recomputeFrom *string
	if existing != nil && isLocalDate(day) {
		start := core.EntryInstants(core.TimeOffDates{StartDate: day, EndDate: day}).StartsAt
		if start < d.NowISO() {
			recomputeFrom = &start
		}
	}
	return Changed[HolidayList]{Result: list, RecomputeFrom: recomputeFrom}, nil
}
