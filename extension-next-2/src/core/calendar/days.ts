// What the calendar says about a day (UC-12). Pure: every function is given its data and its moment.
// Every date and time is in Bern time (BALTO_ZONE); every instant is ISO 8601 in UTC.
import { BALTO_ZONE, patternOnDay, type Instant, type LocalDate, type LocalTime, type WorkingHours } from '../clock';
import { addDays, formatLocalDate, localDateOf, localTimeOf, localToUtcMs, parseLocalDate, parseLocalTime, weekdayOf, type Ymd } from '../clock/zone';

export type Range = { startsAt: Instant; endsAt: Instant };

export type DayCell =
  | { kind: 'working'; from: LocalTime; to: LocalTime }
  | { kind: 'part_time_off'; from: LocalTime; to: LocalTime; offFrom: LocalTime; offTo: LocalTime }
  | { kind: 'time_off' }
  | { kind: 'holiday' }
  | { kind: 'not_working' };

/** How a member enters time off: whole days, or part of a day when times are given. */
export type TimeOffDates = { startDate: LocalDate; endDate: LocalDate; startTime?: LocalTime | null; endTime?: LocalTime | null };

function ymd(day: LocalDate): Ymd {
  const parsed = parseLocalDate(day);
  if (!parsed) throw new RangeError(`Not a date: ${day}`);
  return parsed;
}

export function nextDay(day: LocalDate, n = 1): LocalDate {
  return formatLocalDate(addDays(ymd(day), n));
}

export function localDateOfInstant(instant: Instant): LocalDate {
  return formatLocalDate(localDateOf(BALTO_ZONE, Date.parse(instant)));
}

/** The span of the member's pattern on a day, ignoring time off and holidays. Null on a day not worked. */
function patternSpan(hours: WorkingHours, day: LocalDate): { start: number; end: number; from: LocalTime; to: LocalTime } | null {
  const d = ymd(day);
  const ofDay = patternOnDay(hours, day)[weekdayOf(d)];
  if (!ofDay) return null;
  const from = parseLocalTime(ofDay.from);
  const to = parseLocalTime(ofDay.to);
  if (from === null || to === null) return null;
  const start = localToUtcMs(BALTO_ZONE, d, from);
  const end = to > from ? localToUtcMs(BALTO_ZONE, d, to) : localToUtcMs(BALTO_ZONE, addDays(d, 1), to);
  return end > start ? { start, end, from: ofDay.from, to: ofDay.to } : null;
}

/** A day the member's pattern works that is not a team holiday. Time off is not considered. */
export function isScheduledDay(hours: WorkingHours, day: LocalDate): boolean {
  return !hours.teamHolidays.includes(day) && patternSpan(hours, day) !== null;
}

/** What one day is for a member: working with its hours, partly or wholly off, a team holiday, or not worked. */
export function dayCell(hours: WorkingHours, day: LocalDate): DayCell {
  if (hours.teamHolidays.includes(day)) return { kind: 'holiday' };
  const span = patternSpan(hours, day);
  if (!span) return { kind: 'not_working' };
  const overlaps = hours.timeOff
    .map((off) => ({ start: Math.max(Date.parse(off.startsAt), span.start), end: Math.min(Date.parse(off.endsAt), span.end) }))
    .filter((o) => o.end > o.start)
    .sort((a, b) => a.start - b.start);
  if (overlaps.length === 0) return { kind: 'working', from: span.from, to: span.to };
  let covered = 0;
  let reach = span.start;
  for (const o of overlaps) {
    covered += Math.max(0, o.end - Math.max(o.start, reach));
    reach = Math.max(reach, o.end);
  }
  if (covered >= span.end - span.start) return { kind: 'time_off' };
  const offFrom = overlaps[0]?.start ?? span.start;
  return { kind: 'part_time_off', from: span.from, to: span.to, offFrom: localTimeOf(BALTO_ZONE, offFrom), offTo: localTimeOf(BALTO_ZONE, reach) };
}

/** True when the member works at least part of the day. */
export function canWorkOn(hours: WorkingHours, day: LocalDate): boolean {
  const kind = dayCell(hours, day).kind;
  return kind === 'working' || kind === 'part_time_off';
}

/** The instants of an entry. Whole days run from midnight to midnight in Bern time. */
export function entryInstants(dates: TimeOffDates): Range {
  const startTime = dates.startTime ? parseLocalTime(dates.startTime) : 0;
  const endTime = dates.endTime ? parseLocalTime(dates.endTime) : null;
  if (startTime === null || (dates.endTime && endTime === null)) throw new RangeError('Not a time');
  const startsAt = localToUtcMs(BALTO_ZONE, ymd(dates.startDate), startTime);
  const endsAt = endTime === null ? localToUtcMs(BALTO_ZONE, addDays(ymd(dates.endDate), 1), 0) : localToUtcMs(BALTO_ZONE, ymd(dates.endDate), endTime);
  return { startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString() };
}

/** An entry as the member entered it: dates, and times only where it does not start or end at midnight. */
export function describeTimeOff(range: Range): { startDate: LocalDate; endDate: LocalDate; startTime: LocalTime | null; endTime: LocalTime | null } {
  const start = Date.parse(range.startsAt);
  const end = Date.parse(range.endsAt);
  const startTime = localTimeOf(BALTO_ZONE, start);
  const endTime = localTimeOf(BALTO_ZONE, end);
  return {
    startDate: formatLocalDate(localDateOf(BALTO_ZONE, start)),
    // An entry that ends at midnight ends on the day before.
    endDate: formatLocalDate(localDateOf(BALTO_ZONE, endTime === '00:00' ? end - 1 : end)),
    startTime: startTime === '00:00' ? null : startTime,
    endTime: endTime === '00:00' ? null : endTime,
  };
}

/** The scheduled working days whose hours the range touches. */
export function workingDaysCovered(hours: WorkingHours, range: Range): number {
  const start = Date.parse(range.startsAt);
  const end = Date.parse(range.endsAt);
  let count = 0;
  // A pattern past midnight belongs to the day before, so start one day early.
  for (let day = nextDay(localDateOfInstant(range.startsAt), -1); day <= localDateOfInstant(range.endsAt); day = nextDay(day)) {
    if (hours.teamHolidays.includes(day)) continue;
    const span = patternSpan(hours, day);
    if (span && span.start < end && span.end > start) count += 1;
  }
  return count;
}

/** UC-12 A6: the earliest day time off may start on: the second-last scheduled working day before today. */
export function earliestBackfillDay(hours: WorkingHours, today: LocalDate, workingDays = 2): LocalDate {
  let found = 0;
  let day = today;
  for (let i = 0; i < 60 && found < workingDays; i += 1) {
    day = nextDay(day, -1);
    if (isScheduledDay(hours, day)) found += 1;
  }
  return found < workingDays ? today : day;
}

/** Scheduled working days from the day of `since` up to, not including, the day of `now`. */
export function workingDaysSince(hours: WorkingHours, since: Instant, now: Instant): number {
  let count = 0;
  const last = localDateOfInstant(now);
  for (let day = localDateOfInstant(since); day < last; day = nextDay(day)) if (isScheduledDay(hours, day)) count += 1;
  return count;
}

/**
 * UC-12 E2: overlapping and touching entries become one. Returns the merged range and the
 * entries it absorbs.
 */
export function mergeTimeOff(existing: (Range & { id: string })[], incoming: Range): { range: Range; absorbed: string[] } {
  let range = { ...incoming };
  const absorbed = new Set<string>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const entry of existing) {
      if (absorbed.has(entry.id) || entry.startsAt > range.endsAt || entry.endsAt < range.startsAt) continue;
      absorbed.add(entry.id);
      range = { startsAt: entry.startsAt < range.startsAt ? entry.startsAt : range.startsAt, endsAt: entry.endsAt > range.endsAt ? entry.endsAt : range.endsAt };
      changed = true;
    }
  }
  return { range, absorbed: [...absorbed] };
}
