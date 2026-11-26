package clock

import (
	"testing"
	"time"
)

func base(over func(h *WorkingHours)) WorkingHours {
	h := WorkingHours{Pattern: DefaultPattern, TimeOff: []TimeRange{}, TeamHolidays: []LocalDate{}, ReviewWindows: []LocalTime{}}
	if over != nil {
		over(&h)
	}
	return h
}

func clockOf(members map[string]WorkingHours) WorkingClock {
	return CreateWorkingClock(func(member string) WorkingHours {
		hours, ok := members[member]
		if !ok {
			panic("unknown member " + member)
		}
		return hours
	})
}

func eqF(t *testing.T, got, want float64) {
	t.Helper()
	if got != want {
		t.Errorf("got %v, want %v", got, want)
	}
}

func eqS(t *testing.T, got, want string) {
	t.Helper()
	if got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

func eqB(t *testing.T, got, want bool) {
	t.Helper()
	if got != want {
		t.Errorf("got %v, want %v", got, want)
	}
}

// 2026-11-23 is a Monday. Every clock runs in Bern time (Europe/Zurich), at UTC+1 in November,
// so 09:00–17:00 in Bern is 08:00–16:00 UTC.
func TestWorkingTime(t *testing.T) {
	t.Run("UC-12 working clock: what counts as working time", func(t *testing.T) {
		clock := clockOf(map[string]WorkingHours{"ana": base(nil)})

		t.Run("UC-12: counts the minutes inside the working pattern", func(t *testing.T) {
			eqF(t, clock.WorkingMinutesBetween("ana", "2026-11-23T08:00:00.000Z", "2026-11-23T16:00:00.000Z"), 480)
			eqF(t, clock.WorkingMinutesBetween("ana", "2026-11-23T09:15:00.000Z", "2026-11-23T10:00:00.000Z"), 45)
		})

		t.Run("UC-12: minutes outside the working pattern count as zero", func(t *testing.T) {
			eqF(t, clock.WorkingMinutesBetween("ana", "2026-11-23T16:00:00.000Z", "2026-11-24T08:00:00.000Z"), 0)
			eqF(t, clock.WorkingMinutesBetween("ana", "2026-11-23T05:00:00.000Z", "2026-11-23T20:00:00.000Z"), 480)
			// Monday 16:30 local to Tuesday 09:30 local: 30 minutes on each side of the night.
			eqF(t, clock.WorkingMinutesBetween("ana", "2026-11-23T15:30:00.000Z", "2026-11-24T08:30:00.000Z"), 60)
		})

		t.Run("UC-12: a day the member does not work counts as zero", func(t *testing.T) {
			// Saturday and Sunday.
			eqF(t, clock.WorkingMinutesBetween("ana", "2026-11-28T00:00:00.000Z", "2026-11-30T00:00:00.000Z"), 0)
			// Friday 16:00 local to Monday 10:00 local.
			eqF(t, clock.WorkingMinutesBetween("ana", "2026-11-27T15:00:00.000Z", "2026-11-30T09:00:00.000Z"), 120)
			partTime := clockOf(map[string]WorkingHours{"ivo": base(func(h *WorkingHours) {
				h.Pattern = WorkingPattern{Mon: {From: "09:00", To: "13:00"}, Thu: {From: "09:00", To: "13:00"}}
			})})
			eqF(t, partTime.WorkingMinutesBetween("ivo", "2026-11-23T00:00:00.000Z", "2026-11-30T00:00:00.000Z"), 480)
		})

		t.Run("UC-12: a team holiday counts as zero", func(t *testing.T) {
			withHoliday := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) { h.TeamHolidays = []string{"2026-11-24"} })})
			eqF(t, withHoliday.WorkingMinutesBetween("ana", "2026-11-23T08:00:00.000Z", "2026-11-25T16:00:00.000Z"), 960)
			eqB(t, withHoliday.IsWorkingAt("ana", "2026-11-24T10:00:00.000Z"), false)
		})

		t.Run("UC-12: time off counts as zero", func(t *testing.T) {
			away := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) {
				h.TimeOff = []TimeRange{{StartsAt: "2026-11-23T23:00:00.000Z", EndsAt: "2026-11-25T23:00:00.000Z"}}
			})})
			eqF(t, away.WorkingMinutesBetween("ana", "2026-11-23T08:00:00.000Z", "2026-11-26T16:00:00.000Z"), 960)
			eqB(t, away.IsWorkingAt("ana", "2026-11-24T10:00:00.000Z"), false)
			eqB(t, away.IsWorkingAt("ana", "2026-11-26T10:00:00.000Z"), true)
		})

		t.Run("UC-12: part-day time off removes only its own hours", func(t *testing.T) {
			// Off from 13:00 local on Monday.
			away := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) {
				h.TimeOff = []TimeRange{{StartsAt: "2026-11-23T12:00:00.000Z", EndsAt: "2026-11-23T16:00:00.000Z"}}
			})})
			eqF(t, away.WorkingMinutesBetween("ana", "2026-11-23T00:00:00.000Z", "2026-11-24T00:00:00.000Z"), 240)
			// Off in the middle of the day: 11:00–12:00 local.
			dentist := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) {
				h.TimeOff = []TimeRange{{StartsAt: "2026-11-23T10:00:00.000Z", EndsAt: "2026-11-23T11:00:00.000Z"}}
			})})
			eqF(t, dentist.WorkingMinutesBetween("ana", "2026-11-23T00:00:00.000Z", "2026-11-24T00:00:00.000Z"), 420)
			eqB(t, dentist.IsWorkingAt("ana", "2026-11-23T10:30:00.000Z"), false)
			eqB(t, dentist.IsWorkingAt("ana", "2026-11-23T11:00:00.000Z"), true)
			eqS(t, dentist.InstantAfter("ana", "2026-11-23T09:30:00.000Z", 60), "2026-11-23T11:30:00.000Z")
		})

		t.Run("UC-12: overlapping time off is not subtracted twice", func(t *testing.T) {
			away := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) {
				h.TimeOff = []TimeRange{
					{StartsAt: "2026-11-23T09:00:00.000Z", EndsAt: "2026-11-23T11:00:00.000Z"},
					{StartsAt: "2026-11-23T10:00:00.000Z", EndsAt: "2026-11-23T12:00:00.000Z"},
					{StartsAt: "2026-11-23T10:30:00.000Z", EndsAt: "2026-11-23T10:45:00.000Z"},
					{StartsAt: "2026-11-23T14:00:00.000Z", EndsAt: "2026-11-23T13:00:00.000Z"}, // ends before it starts: ignored
				}
			})})
			eqF(t, away.WorkingMinutesBetween("ana", "2026-11-23T00:00:00.000Z", "2026-11-24T00:00:00.000Z"), 300)
		})

		t.Run("UC-12: zero when the end is not after the start", func(t *testing.T) {
			eqF(t, clock.WorkingMinutesBetween("ana", "2026-11-23T10:00:00.000Z", "2026-11-23T10:00:00.000Z"), 0)
			eqF(t, clock.WorkingMinutesBetween("ana", "2026-11-23T12:00:00.000Z", "2026-11-23T10:00:00.000Z"), 0)
		})

		t.Run("UC-12: isWorkingAt includes the start and excludes the end of the day", func(t *testing.T) {
			eqB(t, clock.IsWorkingAt("ana", "2026-11-23T07:59:59.999Z"), false)
			eqB(t, clock.IsWorkingAt("ana", "2026-11-23T08:00:00.000Z"), true)
			eqB(t, clock.IsWorkingAt("ana", "2026-11-23T16:00:00.000Z"), false)
			eqB(t, clock.IsWorkingAt("ana", "2026-11-28T10:00:00.000Z"), false)
		})

		t.Run("UC-12: a pattern that runs past midnight is counted into the next day", func(t *testing.T) {
			night := clockOf(map[string]WorkingHours{"noa": base(func(h *WorkingHours) { h.Pattern = WorkingPattern{Mon: {From: "23:00", To: "07:00"}} })})
			eqF(t, night.WorkingMinutesBetween("noa", "2026-11-23T00:00:00.000Z", "2026-11-25T00:00:00.000Z"), 480)
			eqB(t, night.IsWorkingAt("noa", "2026-11-24T05:00:00.000Z"), true)
			eqB(t, night.IsWorkingAt("noa", "2026-11-23T05:00:00.000Z"), false)
		})

		t.Run("UC-12 step 2: a changed pattern applies from the day it was saved; earlier days keep the earlier pattern", func(t *testing.T) {
			// Ana worked Monday to Friday until Wednesday 25 November, then Monday to Thursday, 08:00 to 12:00.
			changed := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) {
				h.Pattern = WorkingPattern{Mon: {From: "08:00", To: "12:00"}, Tue: {From: "08:00", To: "12:00"}, Wed: {From: "08:00", To: "12:00"}, Thu: {From: "08:00", To: "12:00"}}
				h.EarlierPatterns = []EarlierPattern{{Until: "2026-11-25", Pattern: DefaultPattern}}
			})})
			// Tuesday 24 November: the earlier pattern, 09:00 to 17:00.
			eqF(t, changed.WorkingMinutesBetween("ana", "2026-11-24T00:00:00.000Z", "2026-11-25T00:00:00.000Z"), 480)
			// Wednesday 25 November: the new pattern, 08:00 to 12:00.
			eqF(t, changed.WorkingMinutesBetween("ana", "2026-11-25T00:00:00.000Z", "2026-11-26T00:00:00.000Z"), 240)
			// Friday 27 November is no longer a working day.
			eqB(t, changed.IsWorkingAt("ana", "2026-11-27T10:00:00.000Z"), false)
		})

		t.Run("UC-12 step 2: several earlier patterns each cover the days before their end", func(t *testing.T) {
			one := WorkingPattern{Mon: {From: "09:00", To: "10:00"}}
			two := WorkingPattern{Mon: {From: "09:00", To: "11:00"}}
			now := WorkingPattern{Mon: {From: "09:00", To: "12:00"}}
			// Listed out of order on purpose.
			changed := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) {
				h.Pattern = now
				h.EarlierPatterns = []EarlierPattern{{Until: "2026-12-07", Pattern: two}, {Until: "2026-11-30", Pattern: one}}
			})})
			monday := func(day string) float64 {
				return changed.WorkingMinutesBetween("ana", day+"T00:00:00.000Z", day+"T23:00:00.000Z")
			}
			eqF(t, monday("2026-11-23"), 60)
			eqF(t, monday("2026-11-30"), 120)
			eqF(t, monday("2026-12-07"), 180)
		})

		t.Run("UC-12 step 2: a member who stopped working has no working time after the change, and the far future is the answer", func(t *testing.T) {
			stopped := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) {
				h.Pattern = WorkingPattern{}
				h.EarlierPatterns = []EarlierPattern{{Until: "2026-11-25", Pattern: DefaultPattern}}
			})})
			eqF(t, stopped.WorkingMinutesBetween("ana", "2026-11-24T08:00:00.000Z", "2026-11-26T16:00:00.000Z"), 480)
			eqS(t, stopped.InstantAfter("ana", "2026-11-25T08:00:00.000Z", 1), FarFuture)
		})
	})
}

func TestInstantAfter(t *testing.T) {
	t.Run("UC-12 working clock: instantAfter", func(t *testing.T) {
		clock := clockOf(map[string]WorkingHours{"ana": base(nil)})

		t.Run("UC-12: lands inside the same day, or carries over nights and weekends", func(t *testing.T) {
			eqS(t, clock.InstantAfter("ana", "2026-11-23T08:00:00.000Z", 90), "2026-11-23T09:30:00.000Z")
			// Friday 16:00 local plus 4 working hours is Monday 12:00 local.
			eqS(t, clock.InstantAfter("ana", "2026-11-27T15:00:00.000Z", 240), "2026-11-30T11:00:00.000Z")
			// Started in the night: counting begins at the start of the day.
			eqS(t, clock.InstantAfter("ana", "2026-11-23T02:00:00.000Z", 30), "2026-11-23T08:30:00.000Z")
		})

		t.Run("UC-12: zero minutes returns the starting instant", func(t *testing.T) {
			eqS(t, clock.InstantAfter("ana", "2026-11-23T02:00:00.000Z", 0), "2026-11-23T02:00:00.000Z")
		})

		t.Run("UC-12: instantAfter is the inverse of workingMinutesBetween for any end inside working hours", func(t *testing.T) {
			tricky := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) {
				h.TeamHolidays = []string{"2026-10-27"}
				h.TimeOff = []TimeRange{
					{StartsAt: "2026-10-22T11:00:00.000Z", EndsAt: "2026-10-22T12:30:00.000Z"},
					{StartsAt: "2026-10-22T12:00:00.000Z", EndsAt: "2026-10-23T08:10:00.000Z"},
				}
			})})
			from := "2026-10-20T03:17:00.000Z"
			start := time.Date(2026, 10, 20, 0, 0, 0, 0, time.UTC).UnixMilli()
			checked := 0
			// Every 7 minutes and 13 seconds over three weeks that include the autumn change.
			for ms := start; ms < start+21*86_400_000; ms += 433_000 {
				to := InstantOfMs(ms)
				if to <= from || !tricky.IsWorkingAt("ana", to) {
					continue
				}
				minutes := tricky.WorkingMinutesBetween("ana", from, to)
				if minutes == 0 {
					continue // the very first working moment: zero minutes maps back to `from`
				}
				if got := tricky.InstantAfter("ana", from, minutes); got != to {
					t.Fatalf("instantAfter(%v) = %s, want %s", minutes, got, to)
				}
				checked++
			}
			if checked <= 500 {
				t.Errorf("checked %d, want more than 500", checked)
			}
		})

		t.Run("UC-12: a member with an empty pattern accrues nothing and gets the far-future sentinel, without looping", func(t *testing.T) {
			idle := clockOf(map[string]WorkingHours{"zed": base(func(h *WorkingHours) { h.Pattern = WorkingPattern{} })})
			eqF(t, idle.WorkingMinutesBetween("zed", "2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"), 0)
			eqS(t, idle.InstantAfter("zed", "2026-11-23T08:00:00.000Z", 1), FarFuture)
			eqS(t, idle.NextDeliveryMoment("zed", "2026-11-23T08:00:00.000Z", false), FarFuture)
			eqS(t, idle.NextDeliveryMoment("zed", "2026-11-23T08:00:00.000Z", true), FarFuture)
			eqB(t, idle.IsWorkingAt("zed", "2026-11-23T08:00:00.000Z"), false)
		})

		t.Run("UC-12: time off without end in sight gives the far-future sentinel", func(t *testing.T) {
			gone := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) {
				h.TimeOff = []TimeRange{{StartsAt: "2026-01-01T00:00:00.000Z", EndsAt: "2100-01-01T00:00:00.000Z"}}
			})})
			eqS(t, gone.InstantAfter("ana", "2026-11-23T08:00:00.000Z", 10), FarFuture)
			eqS(t, gone.NextDeliveryMoment("ana", "2026-11-23T08:00:00.000Z", true), FarFuture)
		})
	})
}

func TestDaylightSaving(t *testing.T) {
	t.Run("UC-12 working clock: daylight saving in Bern time", func(t *testing.T) {
		clock := clockOf(map[string]WorkingHours{"ana": base(nil)})

		t.Run("UC-12: correct across the spring change in Bern (2026-03-29)", func(t *testing.T) {
			// Friday 16:00 CET (15:00Z) to Monday 10:00 CEST (08:00Z): one hour on each side.
			eqF(t, clock.WorkingMinutesBetween("ana", "2026-03-27T15:00:00.000Z", "2026-03-30T08:00:00.000Z"), 120)
			// Monday starts at 09:00 CEST = 07:00Z, an hour earlier in UTC than on Friday.
			eqB(t, clock.IsWorkingAt("ana", "2026-03-30T07:00:00.000Z"), true)
			eqB(t, clock.IsWorkingAt("ana", "2026-03-27T07:00:00.000Z"), false)
			eqS(t, clock.InstantAfter("ana", "2026-03-27T15:00:00.000Z", 120), "2026-03-30T08:00:00.000Z")
		})

		t.Run("UC-12: correct across the autumn change in Bern (2026-10-25)", func(t *testing.T) {
			// Friday 16:00 CEST (14:00Z) to Monday 10:00 CET (09:00Z).
			eqF(t, clock.WorkingMinutesBetween("ana", "2026-10-23T14:00:00.000Z", "2026-10-26T09:00:00.000Z"), 120)
			eqB(t, clock.IsWorkingAt("ana", "2026-10-26T07:30:00.000Z"), false)
			eqB(t, clock.IsWorkingAt("ana", "2026-10-23T07:30:00.000Z"), true)
			eqS(t, clock.InstantAfter("ana", "2026-10-23T14:00:00.000Z", 120), "2026-10-26T09:00:00.000Z")
		})

		t.Run("UC-12: a working day that contains the change counts the hours that really pass", func(t *testing.T) {
			sunday := clockOf(map[string]WorkingHours{"sun": base(func(h *WorkingHours) { h.Pattern = WorkingPattern{Sun: {From: "00:00", To: "06:00"}} })})
			// Spring: 02:00–03:00 does not exist, so five hours pass.
			eqF(t, sunday.WorkingMinutesBetween("sun", "2026-03-28T00:00:00.000Z", "2026-03-30T00:00:00.000Z"), 300)
			// Autumn: 02:00–03:00 happens twice, so seven hours pass.
			eqF(t, sunday.WorkingMinutesBetween("sun", "2026-10-24T00:00:00.000Z", "2026-10-26T00:00:00.000Z"), 420)
		})

		t.Run("UC-12: every member is counted in Bern time, whatever their own hours", func(t *testing.T) {
			both := clockOf(map[string]WorkingHours{
				"ana": base(nil),
				"sam": base(func(h *WorkingHours) { h.Pattern = WorkingPattern{Mon: {From: "15:00", To: "23:00"}} }),
			})
			// 13:00Z–15:00Z on a Monday in November: 14:00–16:00 in Bern.
			from := "2026-11-23T13:00:00.000Z"
			to := "2026-11-23T15:00:00.000Z"
			eqF(t, both.WorkingMinutesBetween("ana", from, to), 120)
			eqF(t, both.WorkingMinutesBetween("sam", from, to), 60)
			eqB(t, both.IsWorkingAt("ana", "2026-11-23T17:00:00.000Z"), false)
			eqB(t, both.IsWorkingAt("sam", "2026-11-23T17:00:00.000Z"), true)
			// A team holiday is a calendar day in Bern: 23:30Z on Sunday is already the holiday Monday.
			holiday := clockOf(map[string]WorkingHours{"sam": base(func(h *WorkingHours) {
				h.Pattern = WorkingPattern{Mon: {From: "00:00", To: "08:00"}}
				h.TeamHolidays = []string{"2026-11-23"}
			})})
			eqF(t, holiday.WorkingMinutesBetween("sam", "2026-11-22T23:00:00.000Z", "2026-11-23T07:00:00.000Z"), 0)
		})

		t.Run("UC-12: the clock is fixed to Europe/Zurich", func(t *testing.T) {
			eqS(t, BaltoZone, "Europe/Zurich")
		})
	})
}

func TestNextDeliveryMoment(t *testing.T) {
	t.Run("UC-09 working clock: nextDeliveryMoment", func(t *testing.T) {
		t.Run("UC-09: with no review windows, a working member is told at once", func(t *testing.T) {
			clock := clockOf(map[string]WorkingHours{"ana": base(nil)})
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-23T10:00:00.000Z", false), "2026-11-23T10:00:00.000Z")
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-23T10:00:00.000Z", true), "2026-11-23T10:00:00.000Z")
		})

		t.Run("UC-09: outside working hours the moment is the next working moment", func(t *testing.T) {
			clock := clockOf(map[string]WorkingHours{"ana": base(nil)})
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-23T18:00:00.000Z", false), "2026-11-24T08:00:00.000Z")
			// Friday evening to Monday morning, also when urgent.
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-27T18:00:00.000Z", true), "2026-11-30T08:00:00.000Z")
		})

		t.Run("UC-09: review windows hold a notification until the next window", func(t *testing.T) {
			clock := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) { h.ReviewWindows = []string{"14:00", "10:00"} })})
			// 09:30 local → 10:00 local.
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-23T08:30:00.000Z", false), "2026-11-23T09:00:00.000Z")
			// 10:00 local exactly is a window.
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-23T09:00:00.000Z", false), "2026-11-23T09:00:00.000Z")
			// 11:00 local → 14:00 local.
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-23T10:00:00.000Z", false), "2026-11-23T13:00:00.000Z")
			// 15:00 local → 10:00 local the next day.
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-23T14:00:00.000Z", false), "2026-11-24T09:00:00.000Z")
			// Friday afternoon → Monday's first window.
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-27T14:00:00.000Z", false), "2026-11-30T09:00:00.000Z")
		})

		t.Run("UC-09: an urgent notification does not wait for a review window", func(t *testing.T) {
			clock := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) { h.ReviewWindows = []string{"10:00", "14:00"} })})
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-23T10:00:00.000Z", true), "2026-11-23T10:00:00.000Z")
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-23T20:00:00.000Z", true), "2026-11-24T08:00:00.000Z")
		})

		t.Run("UC-09: a review window on time off or a holiday is skipped", func(t *testing.T) {
			clock := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) {
				h.ReviewWindows = []string{"10:00"}
				h.TeamHolidays = []string{"2026-11-25"}
				h.TimeOff = []TimeRange{{StartsAt: "2026-11-24T08:00:00.000Z", EndsAt: "2026-11-24T10:00:00.000Z"}}
			})})
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-23T14:00:00.000Z", false), "2026-11-26T09:00:00.000Z")
		})

		t.Run("UC-09: review windows that never fall inside working time fall back to the next working moment", func(t *testing.T) {
			clock := clockOf(map[string]WorkingHours{"ana": base(func(h *WorkingHours) { h.ReviewWindows = []string{"20:00"} })})
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-23T10:00:00.000Z", false), "2026-11-23T10:00:00.000Z")
			eqS(t, clock.NextDeliveryMoment("ana", "2026-11-23T18:00:00.000Z", false), "2026-11-24T08:00:00.000Z")
		})
	})
}
