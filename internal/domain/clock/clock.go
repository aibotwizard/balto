package clock

import (
	"fmt"
	"math"
	"sort"
)

const minuteMs = 60_000

// horizonDays is how far ahead the clock looks for working time before it answers FarFuture: ten years.
const horizonDays = 3660

// windowHorizonDays is how far ahead the clock looks for a review window inside working time.
const windowHorizonDays = 370

type span struct{ start, end int64 }

// parseInstant panics on a text that is not an instant, as the legacy clock throws a RangeError.
func parseInstant(instant Instant) int64 {
	ms, ok := ParseInstantMs(instant)
	if !ok {
		panic(fmt.Sprintf("clock: not an instant: %s", instant))
	}
	return ms
}

func patternHasWorkingDay(pattern WorkingPattern) bool {
	for _, day := range pattern {
		_, fromOK := ParseLocalTime(day.From)
		_, toOK := ParseLocalTime(day.To)
		if fromOK && toOK {
			return true
		}
	}
	return false
}

// mergedTimeOff is time off as sorted spans that do not overlap.
func mergedTimeOff(hours WorkingHours) []span {
	spans := []span{}
	for _, off := range hours.TimeOff {
		start, okStart := ParseInstantMs(off.StartsAt)
		end, okEnd := ParseInstantMs(off.EndsAt)
		if !okStart || !okEnd || end <= start {
			continue
		}
		spans = append(spans, span{start, end})
	}
	sort.SliceStable(spans, func(i, j int) bool { return spans[i].start < spans[j].start })
	merged := []span{}
	for _, s := range spans {
		if n := len(merged); n > 0 && s.start <= merged[n-1].end {
			merged[n-1].end = max(merged[n-1].end, s.end)
		} else {
			merged = append(merged, s)
		}
	}
	return merged
}

type prepared struct {
	hours    WorkingHours
	timeOff  []span
	holidays map[string]bool
	// earlier patterns, by their end, earliest first.
	earlier  []EarlierPattern
	workable bool
	// stopsOn is the first day from which nobody works any more: the current pattern has no working day.
	stopsOn *string
}

func prepare(hours WorkingHours) *prepared {
	earlier := append([]EarlierPattern{}, hours.EarlierPatterns...)
	sort.SliceStable(earlier, func(i, j int) bool { return earlier[i].Until < earlier[j].Until })
	currentWorks := patternHasWorkingDay(hours.Pattern)
	workable := currentWorks
	for _, e := range earlier {
		if patternHasWorkingDay(e.Pattern) {
			workable = true
		}
	}
	var stopsOn *string
	if !currentWorks && len(earlier) > 0 {
		last := earlier[len(earlier)-1].Until
		stopsOn = &last
	}
	holidays := map[string]bool{}
	for _, day := range hours.TeamHolidays {
		holidays[day] = true
	}
	return &prepared{hours: hours, timeOff: mergedTimeOff(hours), holidays: holidays, earlier: earlier, workable: workable, stopsOn: stopsOn}
}

// patternOn is the pattern in force on a day: the first earlier pattern whose end is after the day, else the current one.
func (p *prepared) patternOn(dayKey string) WorkingPattern {
	for _, entry := range p.earlier {
		if dayKey < entry.Until {
			return entry.Pattern
		}
	}
	return p.hours.Pattern
}

// PatternOnDay is the pattern a member works on a day: the earlier pattern that covers it, or the current one.
func PatternOnDay(hours WorkingHours, day LocalDate) WorkingPattern {
	return prepare(hours).patternOn(day)
}

// pastLastWork is true once no later day can hold working time.
func (p *prepared) pastLastWork(day Ymd) bool {
	return p.stopsOn != nil && FormatLocalDate(day) > *p.stopsOn
}

// spansOfDay is the working spans that begin on one calendar day in Bern time, with time off
// removed. A pattern whose end is not after its start runs past midnight into the next day.
func (p *prepared) spansOfDay(day Ymd) []span {
	key := FormatLocalDate(day)
	hoursOfDay, ok := p.patternOn(key)[WeekdayOf(day)]
	if !ok || p.holidays[key] {
		return nil
	}
	from, okFrom := ParseLocalTime(hoursOfDay.From)
	to, okTo := ParseLocalTime(hoursOfDay.To)
	if !okFrom || !okTo {
		return nil
	}
	start := LocalToUtcMs(BaltoZone, day, from)
	var end int64
	if to > from {
		end = LocalToUtcMs(BaltoZone, day, to)
	} else {
		end = LocalToUtcMs(BaltoZone, AddDays(day, 1), to)
	}
	if end <= start {
		return nil
	}
	spans := []span{{start, end}}
	for _, off := range p.timeOff {
		if off.end <= start || off.start >= end {
			continue
		}
		next := []span{}
		for _, s := range spans {
			if off.end <= s.start || off.start >= s.end {
				next = append(next, s)
				continue
			}
			if off.start > s.start {
				next = append(next, span{s.start, off.start})
			}
			if off.end < s.end {
				next = append(next, span{off.end, s.end})
			}
		}
		spans = next
	}
	return spans
}

// firstDayFor is the first calendar day whose spans can reach an instant: the day before, for patterns past midnight.
func firstDayFor(ms int64) Ymd {
	return AddDays(LocalDateOf(BaltoZone, ms), -1)
}

func (p *prepared) minutesBetween(from, to int64) float64 {
	if !p.workable || to <= from {
		return 0
	}
	var total int64
	day := firstDayFor(from)
	lastKey := FormatLocalDate(LocalDateOf(BaltoZone, to))
	for {
		for _, s := range p.spansOfDay(day) {
			if overlap := min(s.end, to) - max(s.start, from); overlap > 0 {
				total += overlap
			}
		}
		if FormatLocalDate(day) >= lastKey {
			break
		}
		day = AddDays(day, 1)
	}
	return float64(total) / minuteMs
}

func (p *prepared) isWorking(at int64) bool {
	if !p.workable {
		return false
	}
	day := firstDayFor(at)
	for i := 0; i < 2; i++ {
		for _, s := range p.spansOfDay(day) {
			if s.start <= at && at < s.end {
				return true
			}
		}
		day = AddDays(day, 1)
	}
	return false
}

// jsRound rounds as JavaScript's Math.round: halves go up.
func jsRound(x float64) float64 { return math.Floor(x + 0.5) }

func (p *prepared) after(from int64, minutes float64) (int64, bool) {
	if minutes <= 0 {
		return from, true
	}
	if !p.workable {
		return 0, false
	}
	left := int64(jsRound(minutes * minuteMs))
	day := firstDayFor(from)
	for i := 0; i < horizonDays; i++ {
		for _, s := range p.spansOfDay(day) {
			start := max(s.start, from)
			length := s.end - start
			if length <= 0 {
				continue
			}
			if length >= left {
				return start + left, true
			}
			left -= length
		}
		if p.pastLastWork(day) {
			return 0, false
		}
		day = AddDays(day, 1)
	}
	return 0, false
}

// nextWorkingMoment is `from` when the member is working then, otherwise the start of the next working span.
func (p *prepared) nextWorkingMoment(from int64) (int64, bool) {
	if !p.workable {
		return 0, false
	}
	day := firstDayFor(from)
	for i := 0; i < horizonDays; i++ {
		for _, s := range p.spansOfDay(day) {
			if s.end > from {
				return max(s.start, from), true
			}
		}
		if p.pastLastWork(day) {
			return 0, false
		}
		day = AddDays(day, 1)
	}
	return 0, false
}

// nextReviewWindow is the first review window at or after `from` that falls inside working time.
func (p *prepared) nextReviewWindow(from int64) (int64, bool) {
	windows := []int{}
	for _, w := range p.hours.ReviewWindows {
		if m, ok := ParseLocalTime(w); ok {
			windows = append(windows, m)
		}
	}
	sort.Ints(windows)
	if !p.workable || len(windows) == 0 {
		return 0, false
	}
	day := firstDayFor(from)
	for i := 0; i < windowHorizonDays; i++ {
		// The spans that can contain a window of this calendar day begin on it or on the day before.
		spans := append(p.spansOfDay(AddDays(day, -1)), p.spansOfDay(day)...)
		if len(spans) > 0 {
			for _, minutesOfDay := range windows {
				at := LocalToUtcMs(BaltoZone, day, minutesOfDay)
				if at < from {
					continue
				}
				for _, s := range spans {
					if s.start <= at && at < s.end {
						return at, true
					}
				}
			}
		}
		day = AddDays(day, 1)
	}
	return 0, false
}

type workingClock struct{ lookup WorkingHoursLookup }

// CreateWorkingClock makes a clock that reads each member's hours from the lookup.
// Its methods panic on a text that is not an instant, as the legacy clock throws.
func CreateWorkingClock(lookup WorkingHoursLookup) WorkingClock {
	return workingClock{lookup: lookup}
}

func (c workingClock) prepared(member string) *prepared { return prepare(c.lookup(member)) }

func (c workingClock) WorkingMinutesBetween(member string, from, to Instant) float64 {
	return c.prepared(member).minutesBetween(parseInstant(from), parseInstant(to))
}

func (c workingClock) InstantAfter(member string, from Instant, minutes float64) Instant {
	at, ok := c.prepared(member).after(parseInstant(from), minutes)
	if !ok {
		return FarFuture
	}
	return InstantOfMs(at)
}

func (c workingClock) NextDeliveryMoment(member string, from Instant, urgent bool) Instant {
	p := c.prepared(member)
	fromMs := parseInstant(from)
	if !urgent && len(p.hours.ReviewWindows) > 0 {
		if window, ok := p.nextReviewWindow(fromMs); ok {
			return InstantOfMs(window)
		}
	}
	moment, ok := p.nextWorkingMoment(fromMs)
	if !ok {
		return FarFuture
	}
	return InstantOfMs(moment)
}

func (c workingClock) IsWorkingAt(member string, at Instant) bool {
	return c.prepared(member).isWorking(parseInstant(at))
}
