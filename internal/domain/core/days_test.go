package core

import (
	"sort"
	"testing"

	"balto/internal/domain/clock"
)

func dayHours(over ...func(h *clock.WorkingHours)) clock.WorkingHours {
	h := clock.WorkingHours{Pattern: clock.DefaultPattern, TimeOff: []clock.TimeRange{}, TeamHolidays: []string{}, ReviewWindows: []string{}}
	for _, f := range over {
		f(&h)
	}
	return h
}

func dates(start, end string, times ...string) TimeOffDates {
	d := TimeOffDates{StartDate: start, EndDate: end}
	if len(times) == 2 {
		d.StartTime, d.EndTime = sp(times[0]), sp(times[1])
	}
	return d
}

func asTimeOff(ranges ...Range) func(h *clock.WorkingHours) {
	return func(h *clock.WorkingHours) {
		for _, r := range ranges {
			h.TimeOff = append(h.TimeOff, clock.TimeRange{StartsAt: r.StartsAt, EndsAt: r.EndsAt})
		}
	}
}

func holidays(days ...string) func(h *clock.WorkingHours) {
	return func(h *clock.WorkingHours) { h.TeamHolidays = days }
}

// 2026-11-23 is a Monday. Bern is at UTC+1 in November: 00:00 in Bern is 23:00 UTC the day before.
func TestCalendarDays(t *testing.T) {
	t.Run("UC-12 calendar days", func(t *testing.T) {
		t.Run("UC-12 step 1: a day is working with its hours, not a working day, or a team holiday", func(t *testing.T) {
			eq(t, DayCellOf(dayHours(), "2026-11-23"), DayCell{Kind: DayWorking, From: "09:00", To: "17:00"})
			eq(t, DayCellOf(dayHours(), "2026-11-28"), DayCell{Kind: DayNotWorking})
			eq(t, DayCellOf(dayHours(holidays("2026-11-23")), "2026-11-23"), DayCell{Kind: DayHoliday})
		})

		t.Run("UC-12 step 3: whole-day time off covers the day; part of a day keeps the working hours and names the hours off", func(t *testing.T) {
			wholeDay := EntryInstants(dates("2026-11-24", "2026-11-24"))
			eq(t, DayCellOf(dayHours(asTimeOff(wholeDay)), "2026-11-24"), DayCell{Kind: DayTimeOff})
			dentist := EntryInstants(dates("2026-11-24", "2026-11-24", "13:00", "15:00"))
			eq(t, DayCellOf(dayHours(asTimeOff(dentist)), "2026-11-24"), DayCell{Kind: DayPartTimeOff, From: "09:00", To: "17:00", OffFrom: "13:00", OffTo: "15:00"})
		})

		t.Run("UC-12 A5: a team holiday wins over time off, and a non-working day over time off", func(t *testing.T) {
			week := EntryInstants(dates("2026-11-23", "2026-11-29"))
			eq(t, DayCellOf(dayHours(asTimeOff(week), holidays("2026-11-25")), "2026-11-25"), DayCell{Kind: DayHoliday})
			eq(t, DayCellOf(dayHours(asTimeOff(week)), "2026-11-28"), DayCell{Kind: DayNotWorking})
		})

		t.Run("UC-12 step 3: whole days run from midnight to midnight in Bern time", func(t *testing.T) {
			eq(t, EntryInstants(dates("2026-11-25", "2026-11-26")), Range{StartsAt: "2026-11-24T23:00:00.000Z", EndsAt: "2026-11-26T23:00:00.000Z"})
			eq(t, EntryInstants(dates("2026-11-24", "2026-11-24", "13:00", "15:00")), Range{StartsAt: "2026-11-24T12:00:00.000Z", EndsAt: "2026-11-24T14:00:00.000Z"})
		})

		t.Run("UC-12 step 3: an entry is described back as dates, with times only for part of a day", func(t *testing.T) {
			eq(t, DescribeTimeOff(Range{StartsAt: "2026-11-24T23:00:00.000Z", EndsAt: "2026-11-26T23:00:00.000Z"}), TimeOffDescription{StartDate: "2026-11-25", EndDate: "2026-11-26", StartTime: nil, EndTime: nil})
			eq(t, DescribeTimeOff(Range{StartsAt: "2026-11-24T12:00:00.000Z", EndsAt: "2026-11-24T14:00:00.000Z"}), TimeOffDescription{StartDate: "2026-11-24", EndDate: "2026-11-24", StartTime: sp("13:00"), EndTime: sp("15:00")})
		})

		t.Run("UC-12 T1: an entry counts the working days it touches, not the calendar days", func(t *testing.T) {
			// Friday to Monday: two working days.
			eq(t, WorkingDaysCovered(dayHours(), EntryInstants(dates("2026-11-27", "2026-11-30"))), 2)
			eq(t, WorkingDaysCovered(dayHours(holidays("2026-11-30")), EntryInstants(dates("2026-11-27", "2026-11-30"))), 1)
			eq(t, WorkingDaysCovered(dayHours(), EntryInstants(dates("2026-11-24", "2026-11-24", "13:00", "15:00"))), 1)
		})

		t.Run("UC-12 A6: time off may start on the last two working days, counted in the member's pattern", func(t *testing.T) {
			// From a Monday the last two working days are Thursday and Friday.
			eq(t, EarliestBackfillDay(dayHours(), "2026-11-23", 2), "2026-11-19")
			// From a Wednesday they are Monday and Tuesday.
			eq(t, EarliestBackfillDay(dayHours(), "2026-11-25", 2), "2026-11-23")
			// A team holiday on the Friday is not a working day.
			eq(t, EarliestBackfillDay(dayHours(holidays("2026-11-20")), "2026-11-23", 2), "2026-11-18")
		})

		t.Run("UC-12 E2: overlapping and touching entries are merged into one", func(t *testing.T) {
			entry := func(id string, r Range) TimeOffEntry {
				return TimeOffEntry{ID: id, StartsAt: r.StartsAt, EndsAt: r.EndsAt}
			}
			existing := []TimeOffEntry{
				entry("a", EntryInstants(dates("2026-11-24", "2026-11-25"))),
				entry("b", EntryInstants(dates("2026-11-27", "2026-11-27"))),
				entry("c", EntryInstants(dates("2026-12-10", "2026-12-10"))),
			}
			// Wednesday to Thursday overlaps a and touches b.
			merged, absorbed := MergeTimeOff(existing, EntryInstants(dates("2026-11-25", "2026-11-26")))
			sort.Strings(absorbed)
			eq(t, absorbed, []string{"a", "b"})
			d := DescribeTimeOff(merged)
			eq(t, [2]string{d.StartDate, d.EndDate}, [2]string{"2026-11-24", "2026-11-27"})
			_, none := MergeTimeOff(existing, EntryInstants(dates("2026-12-01", "2026-12-01")))
			eq(t, none, []string{})
		})

		t.Run("UC-12 E3: working days since a moment are counted in the member's pattern", func(t *testing.T) {
			// Monday 09:00 to the next Tuesday 09:00: Monday to Friday and Monday, six working days begun.
			eq(t, WorkingDaysSince(dayHours(), "2026-11-23T08:00:00.000Z", "2026-12-01T08:00:00.000Z"), 6)
			eq(t, WorkingDaysSince(dayHours(), "2026-11-23T08:00:00.000Z", "2026-11-23T10:00:00.000Z"), 0)
		})
	})
}
