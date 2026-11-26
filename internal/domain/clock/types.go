// Package clock is the working clock (constitution article 7): all clocks count a person's own
// working hours, in Bern time. Pure: no database, no network, and the current time is never
// read; it is always an argument.
package clock

// Instant is ISO 8601 in UTC, for example "2026-11-23T09:00:00.000Z".
type Instant = string

// LocalDate is a calendar day in Bern time: "YYYY-MM-DD".
type LocalDate = string

// LocalTime is a wall-clock time in Bern time: "HH:MM".
type LocalTime = string

// Weekday is a day of the week as the working pattern names it.
type Weekday string

const (
	Mon Weekday = "mon"
	Tue Weekday = "tue"
	Wed Weekday = "wed"
	Thu Weekday = "thu"
	Fri Weekday = "fri"
	Sat Weekday = "sat"
	Sun Weekday = "sun"
)

// DayHours are the hours worked on one day of a pattern.
type DayHours struct {
	From LocalTime `json:"from"`
	To   LocalTime `json:"to"`
}

// WorkingPattern is the days a member works and the hours on each. A day that is absent is not worked.
type WorkingPattern map[Weekday]DayHours

// EarlierPattern is a pattern the member had before they changed it (UC-12 step 2: a change
// applies from the day it was saved). Each covers the days before its Until, back to the
// previous entry's Until.
type EarlierPattern struct {
	Until   LocalDate      `json:"until"`
	Pattern WorkingPattern `json:"pattern"`
}

// TimeRange is a span of time off.
type TimeRange struct {
	StartsAt Instant `json:"startsAt"`
	EndsAt   Instant `json:"endsAt"`
}

// WorkingHours are a member's days and hours, read in Bern time (BaltoZone). There is no per-member zone.
type WorkingHours struct {
	// Pattern is the pattern in force now, and on every day not covered by an earlier pattern.
	Pattern         WorkingPattern   `json:"pattern"`
	EarlierPatterns []EarlierPattern `json:"earlierPatterns,omitempty"`
	TimeOff         []TimeRange      `json:"timeOff"`
	TeamHolidays    []LocalDate      `json:"teamHolidays"`
	ReviewWindows   []LocalTime      `json:"reviewWindows"`
}

// WorkingHoursLookup gives the working hours of a member.
type WorkingHoursLookup func(member string) WorkingHours

// WorkingClock counts working time.
type WorkingClock interface {
	// WorkingMinutesBetween is the working minutes a member accrues between two instants. Zero
	// when `to` is not after `from`. The value is exact and may carry a fraction when the instants
	// are not on a whole minute.
	WorkingMinutesBetween(member string, from, to Instant) float64
	// InstantAfter is the earliest instant at which a member will have accrued the given working
	// minutes. Returns `from` for zero or fewer minutes, and FarFuture when the member never
	// accrues them.
	InstantAfter(member string, from Instant, minutes float64) Instant
	// NextDeliveryMoment is the member's next working moment, honouring review windows unless urgent.
	NextDeliveryMoment(member string, from Instant, urgent bool) Instant
	IsWorkingAt(member string, at Instant) bool
}

// DefaultPattern is Monday to Friday, 09:00 to 17:00. Callers must not modify it.
var DefaultPattern = WorkingPattern{
	Mon: {From: "09:00", To: "17:00"},
	Tue: {From: "09:00", To: "17:00"},
	Wed: {From: "09:00", To: "17:00"},
	Thu: {From: "09:00", To: "17:00"},
	Fri: {From: "09:00", To: "17:00"},
}

// FarFuture is returned when a member never reaches the asked moment: an empty pattern, or time
// off that covers the whole search horizon. Callers must treat it as "never".
const FarFuture Instant = "9999-12-31T23:59:59.999Z"
