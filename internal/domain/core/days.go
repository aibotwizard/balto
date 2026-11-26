package core

// What the calendar says about a day (UC-12). Pure: every function is given its data and its moment.
// Every date and time is in Bern time (BaltoZone); every instant is ISO 8601 in UTC.
// (Legacy core/calendar/days.ts.)

import (
	"fmt"
	"slices"
	"sort"

	"balto/internal/domain/clock"
)

// Range is a span of time.
type Range struct {
	StartsAt clock.Instant `json:"startsAt"`
	EndsAt   clock.Instant `json:"endsAt"`
}

// DayCellKind is what one day is for a member.
type DayCellKind string

const (
	DayWorking     DayCellKind = "working"
	DayPartTimeOff DayCellKind = "part_time_off"
	DayTimeOff     DayCellKind = "time_off"
	DayHoliday     DayCellKind = "holiday"
	DayNotWorking  DayCellKind = "not_working"
)

// DayCell is one day of a member's calendar. From and To are set for working and part_time_off;
// OffFrom and OffTo for part_time_off only.
type DayCell struct {
	Kind    DayCellKind     `json:"kind"`
	From    clock.LocalTime `json:"from,omitempty"`
	To      clock.LocalTime `json:"to,omitempty"`
	OffFrom clock.LocalTime `json:"offFrom,omitempty"`
	OffTo   clock.LocalTime `json:"offTo,omitempty"`
}

// TimeOffDates is how a member enters time off: whole days, or part of a day when times are given.
type TimeOffDates struct {
	StartDate clock.LocalDate  `json:"startDate"`
	EndDate   clock.LocalDate  `json:"endDate"`
	StartTime *clock.LocalTime `json:"startTime,omitempty"`
	EndTime   *clock.LocalTime `json:"endTime,omitempty"`
}

// TimeOffDescription is an entry as the member entered it.
type TimeOffDescription struct {
	StartDate clock.LocalDate  `json:"startDate"`
	EndDate   clock.LocalDate  `json:"endDate"`
	StartTime *clock.LocalTime `json:"startTime"`
	EndTime   *clock.LocalTime `json:"endTime"`
}

// ymd panics on a text that is not a date, as the legacy code throws a RangeError.
func ymd(day clock.LocalDate) clock.Ymd {
	parsed, ok := clock.ParseLocalDate(day)
	if !ok {
		panic(fmt.Sprintf("calendar: not a date: %s", day))
	}
	return parsed
}

func mustMs(instant string) int64 {
	ms, ok := clock.ParseInstantMs(instant)
	if !ok {
		panic(fmt.Sprintf("calendar: not an instant: %s", instant))
	}
	return ms
}

// NextDay is the day n days after a day (n may be negative).
func NextDay(day clock.LocalDate, n int) clock.LocalDate {
	return clock.FormatLocalDate(clock.AddDays(ymd(day), n))
}

// LocalDateOfInstant is the Bern calendar day of an instant.
func LocalDateOfInstant(instant clock.Instant) clock.LocalDate {
	return clock.FormatLocalDate(clock.LocalDateOf(clock.BaltoZone, mustMs(instant)))
}

type patternSpanT struct {
	start, end int64
	from, to   clock.LocalTime
}

// patternSpan is the span of the member's pattern on a day, ignoring time off and holidays. Nil on a day not worked.
func patternSpan(hours clock.WorkingHours, day clock.LocalDate) *patternSpanT {
	d := ymd(day)
	ofDay, ok := clock.PatternOnDay(hours, day)[clock.WeekdayOf(d)]
	if !ok {
		return nil
	}
	from, okFrom := clock.ParseLocalTime(ofDay.From)
	to, okTo := clock.ParseLocalTime(ofDay.To)
	if !okFrom || !okTo {
		return nil
	}
	start := clock.LocalToUtcMs(clock.BaltoZone, d, from)
	var end int64
	if to > from {
		end = clock.LocalToUtcMs(clock.BaltoZone, d, to)
	} else {
		end = clock.LocalToUtcMs(clock.BaltoZone, clock.AddDays(d, 1), to)
	}
	if end <= start {
		return nil
	}
	return &patternSpanT{start: start, end: end, from: ofDay.From, to: ofDay.To}
}

// IsScheduledDay is a day the member's pattern works that is not a team holiday. Time off is not considered.
func IsScheduledDay(hours clock.WorkingHours, day clock.LocalDate) bool {
	return !slices.Contains(hours.TeamHolidays, day) && patternSpan(hours, day) != nil
}

// DayCellOf is what one day is for a member: working with its hours, partly or wholly off, a team
// holiday, or not worked. (Legacy dayCell; renamed because DayCell is the type.)
func DayCellOf(hours clock.WorkingHours, day clock.LocalDate) DayCell {
	if slices.Contains(hours.TeamHolidays, day) {
		return DayCell{Kind: DayHoliday}
	}
	span := patternSpan(hours, day)
	if span == nil {
		return DayCell{Kind: DayNotWorking}
	}
	type overlap struct{ start, end int64 }
	overlaps := []overlap{}
	for _, off := range hours.TimeOff {
		s, okS := clock.ParseInstantMs(off.StartsAt)
		e, okE := clock.ParseInstantMs(off.EndsAt)
		if !okS || !okE { // NaN in the legacy code: never overlaps
			continue
		}
		o := overlap{start: max(s, span.start), end: min(e, span.end)}
		if o.end > o.start {
			overlaps = append(overlaps, o)
		}
	}
	sort.SliceStable(overlaps, func(i, j int) bool { return overlaps[i].start < overlaps[j].start })
	if len(overlaps) == 0 {
		return DayCell{Kind: DayWorking, From: span.from, To: span.to}
	}
	var covered int64
	reach := span.start
	for _, o := range overlaps {
		covered += max(0, o.end-max(o.start, reach))
		reach = max(reach, o.end)
	}
	if covered >= span.end-span.start {
		return DayCell{Kind: DayTimeOff}
	}
	offFrom := overlaps[0].start
	return DayCell{
		Kind:    DayPartTimeOff,
		From:    span.from,
		To:      span.to,
		OffFrom: clock.LocalTimeOf(clock.BaltoZone, offFrom),
		OffTo:   clock.LocalTimeOf(clock.BaltoZone, reach),
	}
}

// CanWorkOn is true when the member works at least part of the day.
func CanWorkOn(hours clock.WorkingHours, day clock.LocalDate) bool {
	kind := DayCellOf(hours, day).Kind
	return kind == DayWorking || kind == DayPartTimeOff
}

// EntryInstants is the instants of an entry. Whole days run from midnight to midnight in Bern
// time. It panics on a time that is not a time, as the legacy code throws; callers check first.
func EntryInstants(dates TimeOffDates) Range {
	startTime := 0
	if dates.StartTime != nil && *dates.StartTime != "" {
		t, ok := clock.ParseLocalTime(*dates.StartTime)
		if !ok {
			panic("calendar: not a time")
		}
		startTime = t
	}
	hasEnd := dates.EndTime != nil && *dates.EndTime != ""
	endTime := 0
	if hasEnd {
		t, ok := clock.ParseLocalTime(*dates.EndTime)
		if !ok {
			panic("calendar: not a time")
		}
		endTime = t
	}
	startsAt := clock.LocalToUtcMs(clock.BaltoZone, ymd(dates.StartDate), startTime)
	var endsAt int64
	if hasEnd {
		endsAt = clock.LocalToUtcMs(clock.BaltoZone, ymd(dates.EndDate), endTime)
	} else {
		endsAt = clock.LocalToUtcMs(clock.BaltoZone, clock.AddDays(ymd(dates.EndDate), 1), 0)
	}
	return Range{StartsAt: clock.InstantOfMs(startsAt), EndsAt: clock.InstantOfMs(endsAt)}
}

// DescribeTimeOff is an entry as the member entered it: dates, and times only where it does not start or end at midnight.
func DescribeTimeOff(r Range) TimeOffDescription {
	start := mustMs(r.StartsAt)
	end := mustMs(r.EndsAt)
	startTime := clock.LocalTimeOf(clock.BaltoZone, start)
	endTime := clock.LocalTimeOf(clock.BaltoZone, end)
	endDay := end
	// An entry that ends at midnight ends on the day before.
	if endTime == "00:00" {
		endDay = end - 1
	}
	d := TimeOffDescription{
		StartDate: clock.FormatLocalDate(clock.LocalDateOf(clock.BaltoZone, start)),
		EndDate:   clock.FormatLocalDate(clock.LocalDateOf(clock.BaltoZone, endDay)),
	}
	if startTime != "00:00" {
		d.StartTime = &startTime
	}
	if endTime != "00:00" {
		d.EndTime = &endTime
	}
	return d
}

// WorkingDaysCovered is the scheduled working days whose hours the range touches.
func WorkingDaysCovered(hours clock.WorkingHours, r Range) int {
	start := mustMs(r.StartsAt)
	end := mustMs(r.EndsAt)
	count := 0
	// A pattern past midnight belongs to the day before, so start one day early.
	last := LocalDateOfInstant(r.EndsAt)
	for day := NextDay(LocalDateOfInstant(r.StartsAt), -1); day <= last; day = NextDay(day, 1) {
		if slices.Contains(hours.TeamHolidays, day) {
			continue
		}
		if span := patternSpan(hours, day); span != nil && span.start < end && span.end > start {
			count++
		}
	}
	return count
}

// EarliestBackfillDay is UC-12 A6: the earliest day time off may start on: the second-last
// scheduled working day before today. The legacy default for workingDays is 2.
func EarliestBackfillDay(hours clock.WorkingHours, today clock.LocalDate, workingDays int) clock.LocalDate {
	found := 0
	day := today
	for i := 0; i < 60 && found < workingDays; i++ {
		day = NextDay(day, -1)
		if IsScheduledDay(hours, day) {
			found++
		}
	}
	if found < workingDays {
		return today
	}
	return day
}

// WorkingDaysSince is the scheduled working days from the day of `since` up to, not including, the day of `now`.
func WorkingDaysSince(hours clock.WorkingHours, since, now clock.Instant) int {
	count := 0
	last := LocalDateOfInstant(now)
	for day := LocalDateOfInstant(since); day < last; day = NextDay(day, 1) {
		if IsScheduledDay(hours, day) {
			count++
		}
	}
	return count
}

// TimeOffEntry is a stored entry with its ID.
type TimeOffEntry struct {
	ID       string        `json:"id"`
	StartsAt clock.Instant `json:"startsAt"`
	EndsAt   clock.Instant `json:"endsAt"`
}

// MergeTimeOff is UC-12 E2: overlapping and touching entries become one. Returns the merged range
// and the IDs of the entries it absorbs.
func MergeTimeOff(existing []TimeOffEntry, incoming Range) (Range, []string) {
	r := incoming
	absorbed := []string{}
	isAbsorbed := map[string]bool{}
	for changed := true; changed; {
		changed = false
		for _, entry := range existing {
			if isAbsorbed[entry.ID] || entry.StartsAt > r.EndsAt || entry.EndsAt < r.StartsAt {
				continue
			}
			isAbsorbed[entry.ID] = true
			absorbed = append(absorbed, entry.ID)
			if entry.StartsAt < r.StartsAt {
				r.StartsAt = entry.StartsAt
			}
			if entry.EndsAt > r.EndsAt {
				r.EndsAt = entry.EndsAt
			}
			changed = true
		}
	}
	return r, absorbed
}
