package clock

// Time-zone arithmetic. Pure: every function takes its instant as an argument.

import (
	"fmt"
	"regexp"
	"strconv"
	"sync"
	"time"
	_ "time/tzdata" // Europe/Zurich without the system's zoneinfo
)

// BaltoZone is the one time Balto keeps for everyone: Bern, Switzerland. Europe/Zurich is its IANA name.
const BaltoZone = "Europe/Zurich"

// Ymd is a calendar day.
type Ymd struct{ Y, M, D int }

var locations sync.Map

func locationFor(zone string) *time.Location {
	if loc, ok := locations.Load(zone); ok {
		return loc.(*time.Location)
	}
	loc, err := time.LoadLocation(zone)
	if err != nil {
		panic(fmt.Sprintf("clock: unknown time zone %q: %v", zone, err))
	}
	locations.Store(zone, loc)
	return loc
}

// OffsetMs is the zone's offset from UTC at an instant, in milliseconds (positive east of Greenwich).
func OffsetMs(zone string, utcMs int64) int64 {
	_, offset := time.UnixMilli(utcMs).In(locationFor(zone)).Zone()
	// As the legacy code: the local wall clock to the second, minus the instant to the second.
	return int64(offset) * 1000
}

// LocalDateOf is the calendar day an instant falls on in a zone.
func LocalDateOf(zone string, utcMs int64) Ymd {
	t := time.UnixMilli(utcMs).In(locationFor(zone))
	return Ymd{Y: t.Year(), M: int(t.Month()), D: t.Day()}
}

func dateUTC(y, m, d, minutes int) int64 {
	return time.Date(y, time.Month(m), d, 0, minutes, 0, 0, time.UTC).UnixMilli()
}

// LocalToUtcMs is the instant of a wall-clock time on a calendar day in a zone.
// A time skipped by the spring change maps to the same time one hour later;
// a time repeated by the autumn change maps to its second occurrence.
func LocalToUtcMs(zone string, day Ymd, minutesOfDay int) int64 {
	local := dateUTC(day.Y, day.M, day.D, minutesOfDay)
	first := local - OffsetMs(zone, local)
	return local - OffsetMs(zone, first)
}

func pad(n, width int) string {
	s := strconv.Itoa(n)
	for len(s) < width {
		s = "0" + s
	}
	return s
}

// LocalTimeOf is the wall-clock time of an instant in a zone, as "HH:MM".
func LocalTimeOf(zone string, utcMs int64) LocalTime {
	t := time.UnixMilli(utcMs).In(locationFor(zone))
	return pad(t.Hour(), 2) + ":" + pad(t.Minute(), 2)
}

var localDatePattern = regexp.MustCompile(`^(\d{4})-(\d{2})-(\d{2})$`)

// ParseLocalDate reads "YYYY-MM-DD" as a day; false when it is not a real date.
func ParseLocalDate(text LocalDate) (Ymd, bool) {
	match := localDatePattern.FindStringSubmatch(text)
	if match == nil {
		return Ymd{}, false
	}
	y, _ := strconv.Atoi(match[1])
	m, _ := strconv.Atoi(match[2])
	d, _ := strconv.Atoi(match[3])
	day := Ymd{Y: y, M: m, D: d}
	if FormatLocalDate(AddDays(day, 0)) != text {
		return Ymd{}, false
	}
	return day, true
}

// AddDays moves a day by n calendar days.
func AddDays(day Ymd, n int) Ymd {
	t := time.Date(day.Y, time.Month(day.M), day.D+n, 0, 0, 0, 0, time.UTC)
	return Ymd{Y: t.Year(), M: int(t.Month()), D: t.Day()}
}

var weekdays = [...]Weekday{Sun, Mon, Tue, Wed, Thu, Fri, Sat}

// WeekdayOf is the day of the week of a calendar day.
func WeekdayOf(day Ymd) Weekday {
	return weekdays[time.Date(day.Y, time.Month(day.M), day.D, 0, 0, 0, 0, time.UTC).Weekday()]
}

// FormatLocalDate writes a day as "YYYY-MM-DD".
func FormatLocalDate(day Ymd) LocalDate {
	return pad(day.Y, 4) + "-" + pad(day.M, 2) + "-" + pad(day.D, 2)
}

var localTimePattern = regexp.MustCompile(`^(\d{1,2}):(\d{2})$`)

// ParseLocalTime gives the minutes since midnight of "HH:MM"; false when the text is not a time.
// "24:00" is the end of the day.
func ParseLocalTime(text LocalTime) (int, bool) {
	match := localTimePattern.FindStringSubmatch(text)
	if match == nil {
		return 0, false
	}
	h, _ := strconv.Atoi(match[1])
	m, _ := strconv.Atoi(match[2])
	if m > 59 || h > 24 || (h == 24 && m != 0) {
		return 0, false
	}
	return h*60 + m, true
}

const isoLayout = "2006-01-02T15:04:05.000Z"

// ParseInstantMs reads an ISO 8601 instant as milliseconds since the epoch, as JavaScript's
// Date.parse does for the instants Balto writes. False when it is not an instant.
func ParseInstantMs(instant string) (int64, bool) {
	t, err := time.Parse(time.RFC3339Nano, instant)
	if err != nil {
		return 0, false
	}
	return t.Unix()*1000 + int64(t.Nanosecond())/int64(time.Millisecond), true
}

// InstantOfMs writes milliseconds since the epoch as JavaScript's toISOString does.
func InstantOfMs(ms int64) Instant {
	return time.UnixMilli(ms).UTC().Format(isoLayout)
}

// ToInstant writes a time as JavaScript's toISOString does: UTC, to the millisecond.
func ToInstant(t time.Time) Instant {
	return InstantOfMs(t.UnixMilli())
}

// ParseInstant reads an ISO 8601 instant as a time, to the millisecond.
func ParseInstant(instant string) (time.Time, bool) {
	ms, ok := ParseInstantMs(instant)
	if !ok {
		return time.Time{}, false
	}
	return time.UnixMilli(ms).UTC(), true
}
