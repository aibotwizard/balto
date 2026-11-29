// The working clock (constitution article 7): all clocks count a person's own working hours, in Bern time.
// Pure: no database, no network, and the current time is never read; it is always an argument.

import { FAR_FUTURE } from './types';
import type { Instant, LocalDate, WorkingClock, WorkingHours, WorkingHoursLookup, WorkingPattern } from './types';
import { addDays, BALTO_ZONE, formatLocalDate, localDateOf, localToUtcMs, parseLocalTime, weekdayOf } from './zone';
import type { Ymd } from './zone';

const MINUTE = 60_000;
/** How far ahead the clock looks for working time before it answers FAR_FUTURE: ten years. */
const HORIZON_DAYS = 3660;
/** How far ahead the clock looks for a review window inside working time. */
const WINDOW_HORIZON_DAYS = 370;

type Span = { start: number; end: number };

function parseInstant(instant: Instant): number {
  const ms = Date.parse(instant);
  if (Number.isNaN(ms)) throw new RangeError(`Not an instant: ${instant}`);
  return ms;
}

function toInstant(ms: number): Instant {
  return new Date(ms).toISOString();
}

function patternHasWorkingDay(pattern: WorkingPattern): boolean {
  return Object.values(pattern).some((day) => {
    if (!day) return false;
    return parseLocalTime(day.from) !== null && parseLocalTime(day.to) !== null;
  });
}

/** Time off as sorted spans that do not overlap. */
function mergedTimeOff(hours: WorkingHours): Span[] {
  const spans: Span[] = [];
  for (const off of hours.timeOff) {
    const start = Date.parse(off.startsAt);
    const end = Date.parse(off.endsAt);
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) continue;
    spans.push({ start, end });
  }
  spans.sort((a, b) => a.start - b.start);
  const merged: Span[] = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else merged.push({ ...span });
  }
  return merged;
}

type Prepared = {
  hours: WorkingHours;
  timeOff: Span[];
  holidays: Set<string>;
  /** Earlier patterns, by their end, earliest first. */
  earlier: { until: string; pattern: WorkingPattern }[];
  workable: boolean;
  /** The first day from which nobody works any more: the current pattern has no working day. */
  stopsOn: string | null;
};

function prepare(hours: WorkingHours): Prepared {
  const earlier = [...(hours.earlierPatterns ?? [])].sort((a, b) => (a.until < b.until ? -1 : a.until > b.until ? 1 : 0));
  const currentWorks = patternHasWorkingDay(hours.pattern);
  const lastChange = earlier[earlier.length - 1]?.until ?? null;
  return {
    hours,
    timeOff: mergedTimeOff(hours),
    holidays: new Set(hours.teamHolidays),
    earlier,
    workable: currentWorks || earlier.some((e) => patternHasWorkingDay(e.pattern)),
    stopsOn: currentWorks ? null : lastChange,
  };
}

/** The pattern in force on a day: the first earlier pattern whose end is after the day, else the current one. */
function patternOn(p: Prepared, dayKey: string): WorkingPattern {
  for (const entry of p.earlier) if (dayKey < entry.until) return entry.pattern;
  return p.hours.pattern;
}

/** The pattern a member works on a day: the earlier pattern that covers it, or the current one. Pure. */
export function patternOnDay(hours: WorkingHours, day: LocalDate): WorkingPattern {
  return patternOn(prepare(hours), day);
}

/** True once no later day can hold working time. */
function pastLastWork(p: Prepared, day: Ymd): boolean {
  return p.stopsOn !== null && formatLocalDate(day) > p.stopsOn;
}

/**
 * The working spans that begin on one calendar day in Bern time, with time off removed.
 * A pattern whose end is not after its start runs past midnight into the next day.
 */
function spansOfDay(p: Prepared, day: Ymd): Span[] {
  const key = formatLocalDate(day);
  const hoursOfDay = patternOn(p, key)[weekdayOf(day)];
  if (!hoursOfDay || p.holidays.has(key)) return [];
  const from = parseLocalTime(hoursOfDay.from);
  const to = parseLocalTime(hoursOfDay.to);
  if (from === null || to === null) return [];
  const start = localToUtcMs(BALTO_ZONE, day, from);
  const end = to > from ? localToUtcMs(BALTO_ZONE, day, to) : localToUtcMs(BALTO_ZONE, addDays(day, 1), to);
  if (end <= start) return [];

  let spans: Span[] = [{ start, end }];
  for (const off of p.timeOff) {
    if (off.end <= start || off.start >= end) continue;
    const next: Span[] = [];
    for (const span of spans) {
      if (off.end <= span.start || off.start >= span.end) {
        next.push(span);
        continue;
      }
      if (off.start > span.start) next.push({ start: span.start, end: off.start });
      if (off.end < span.end) next.push({ start: off.end, end: span.end });
    }
    spans = next;
  }
  return spans;
}

/** The first calendar day whose spans can reach an instant: the day before, for patterns past midnight. */
function firstDayFor(p: Prepared, ms: number): Ymd {
  return addDays(localDateOf(BALTO_ZONE, ms), -1);
}

function minutesBetween(p: Prepared, from: number, to: number): number {
  if (!p.workable || to <= from) return 0;
  let total = 0;
  let day = firstDayFor(p, from);
  const lastDay = localDateOf(BALTO_ZONE, to);
  const lastKey = formatLocalDate(lastDay);
  for (;;) {
    for (const span of spansOfDay(p, day)) {
      const overlap = Math.min(span.end, to) - Math.max(span.start, from);
      if (overlap > 0) total += overlap;
    }
    if (formatLocalDate(day) >= lastKey) break;
    day = addDays(day, 1);
  }
  return total / MINUTE;
}

function isWorking(p: Prepared, at: number): boolean {
  if (!p.workable) return false;
  let day = firstDayFor(p, at);
  for (let i = 0; i < 2; i += 1) {
    if (spansOfDay(p, day).some((span) => span.start <= at && at < span.end)) return true;
    day = addDays(day, 1);
  }
  return false;
}

function after(p: Prepared, from: number, minutes: number): number | null {
  if (minutes <= 0) return from;
  if (!p.workable) return null;
  let left = Math.round(minutes * MINUTE);
  let day = firstDayFor(p, from);
  for (let i = 0; i < HORIZON_DAYS; i += 1) {
    for (const span of spansOfDay(p, day)) {
      const start = Math.max(span.start, from);
      const length = span.end - start;
      if (length <= 0) continue;
      if (length >= left) return start + left;
      left -= length;
    }
    if (pastLastWork(p, day)) return null;
    day = addDays(day, 1);
  }
  return null;
}

/** `from` when the member is working then, otherwise the start of the next working span. */
function nextWorkingMoment(p: Prepared, from: number): number | null {
  if (!p.workable) return null;
  let day = firstDayFor(p, from);
  for (let i = 0; i < HORIZON_DAYS; i += 1) {
    for (const span of spansOfDay(p, day)) {
      if (span.end > from) return Math.max(span.start, from);
    }
    if (pastLastWork(p, day)) return null;
    day = addDays(day, 1);
  }
  return null;
}

/** The first review window at or after `from` that falls inside working time. */
function nextReviewWindow(p: Prepared, from: number): number | null {
  const windows = p.hours.reviewWindows
    .map(parseLocalTime)
    .filter((m): m is number => m !== null)
    .sort((a, b) => a - b);
  if (!p.workable || windows.length === 0) return null;
  let day = firstDayFor(p, from);
  for (let i = 0; i < WINDOW_HORIZON_DAYS; i += 1) {
    // The spans that can contain a window of this calendar day begin on it or on the day before.
    const spans = [...spansOfDay(p, addDays(day, -1)), ...spansOfDay(p, day)];
    if (spans.length > 0) {
      for (const minutesOfDay of windows) {
        const at = localToUtcMs(BALTO_ZONE, day, minutesOfDay);
        if (at >= from && spans.some((span) => span.start <= at && at < span.end)) return at;
      }
    }
    day = addDays(day, 1);
  }
  return null;
}

export function createWorkingClock(lookup: WorkingHoursLookup): WorkingClock {
  const prepared = (member: string) => prepare(lookup(member));
  return {
    workingMinutesBetween(member, from, to) {
      return minutesBetween(prepared(member), parseInstant(from), parseInstant(to));
    },
    instantAfter(member, from, minutes) {
      const at = after(prepared(member), parseInstant(from), minutes);
      return at === null ? FAR_FUTURE : toInstant(at);
    },
    nextDeliveryMoment(member, from, urgent) {
      const p = prepared(member);
      const fromMs = parseInstant(from);
      if (!urgent && p.hours.reviewWindows.length > 0) {
        const window = nextReviewWindow(p, fromMs);
        if (window !== null) return toInstant(window);
      }
      const moment = nextWorkingMoment(p, fromMs);
      return moment === null ? FAR_FUTURE : toInstant(moment);
    },
    isWorkingAt(member, at) {
      return isWorking(prepared(member), parseInstant(at));
    },
  };
}
