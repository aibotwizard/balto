/* Wording of times and states. Source: docs/ux/foundations.md, section 8.1, and
   docs/use-cases.md, section 3.

   These helpers only put words on values the API already computed. The duration
   formatter takes working minutes and has no input for two timestamps, so the app
   cannot work out a duration by itself (foundations, section 13). */

/** Balto shows every date and time in Bern time, whatever the device's zone. Europe/Zurich is its IANA name. */
export const BALTO_TIME_ZONE = 'Europe/Zurich';

const MINUTES_PER_HOUR = 60;
/** Used only to split a long duration into "working days and hours" for display. */
export const DEFAULT_WORKING_DAY_MINUTES = 480;

function split(mins: number, minutesPerWorkingDay: number): { days: number; hours: number; minutes: number } {
  let total = Math.round(Math.abs(mins));
  if (total >= minutesPerWorkingDay) {
    // A working day or more: days and whole hours.
    const days = Math.floor(total / minutesPerWorkingDay);
    let hours = Math.round((total - days * minutesPerWorkingDay) / MINUTES_PER_HOUR);
    const hoursPerDay = minutesPerWorkingDay / MINUTES_PER_HOUR;
    if (hours >= hoursPerDay) return { days: days + 1, hours: 0, minutes: 0 };
    hours = Math.max(0, hours);
    return { days, hours, minutes: 0 };
  }
  // Above 2 hours the minutes are rounded to 5.
  if (total > 2 * MINUTES_PER_HOUR) total = Math.round(total / 5) * 5;
  if (total >= minutesPerWorkingDay) return { days: 1, hours: 0, minutes: 0 };
  return { days: 0, hours: Math.floor(total / MINUTES_PER_HOUR), minutes: total % MINUTES_PER_HOUR };
}

/**
 * A duration in working time: "35 min", "2 h 10 min", "2 working days 3 h".
 * `mins` is a number of working minutes from the API. A negative value is formatted
 * by its size; the caller adds "past target".
 */
export function formatWorkingMinutes(mins: number, minutesPerWorkingDay: number = DEFAULT_WORKING_DAY_MINUTES): string {
  if (!Number.isFinite(mins)) return '';
  const { days, hours, minutes } = split(mins, minutesPerWorkingDay);
  if (days > 0) {
    const d = `${days} working ${days === 1 ? 'day' : 'days'}`;
    return hours > 0 ? `${d} ${hours} h` : d;
  }
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

/** The same duration in full words, for the spoken label of a clock: "2 hours 10 minutes". */
export function formatWorkingMinutesSpoken(
  mins: number,
  minutesPerWorkingDay: number = DEFAULT_WORKING_DAY_MINUTES,
): string {
  if (!Number.isFinite(mins)) return '';
  const { days, hours, minutes } = split(mins, minutesPerWorkingDay);
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} working ${days === 1 ? 'day' : 'days'}`);
  if (hours > 0) parts.push(`${hours} ${hours === 1 ? 'hour' : 'hours'}`);
  if (minutes > 0 || parts.length === 0) parts.push(`${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`);
  return parts.join(' ');
}

function parse(at: string): Date | null {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Whole minutes between a moment and now, never negative. Null when `at` is not a date. */
export function ageInMinutes(at: string, now: Date = new Date()): number | null {
  const date = parse(at);
  if (!date) return null;
  return Math.max(0, Math.floor((now.getTime() - date.getTime()) / 60_000));
}

/**
 * An age: "just now", "12 min ago", "2 h ago", "2 days ago", then a date after 7 days ("14 Nov").
 * This is wall-clock age of a stored moment such as "last seen", not a working-time duration.
 */
export function formatRelative(at: string, now: Date = new Date()): string {
  const date = parse(at);
  const mins = ageInMinutes(at, now);
  if (!date || mins === null) return '';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)} h ago`;
  const days = Math.floor(mins / (24 * 60));
  if (days <= 7) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  return formatDate(date, now);
}

const bernDayKey = new Intl.DateTimeFormat('en-CA', { timeZone: BALTO_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** The calendar day of a moment in Bern, as days since 1970-01-01. */
function bernDay(date: Date): number {
  return Date.parse(`${bernDayKey.format(date)}T00:00:00Z`) / 86_400_000;
}

function bernYear(date: Date): string {
  return bernDayKey.format(date).slice(0, 4);
}

function formatDate(date: Date, now: Date): string {
  const sameYear = bernYear(date) === bernYear(now);
  return new Intl.DateTimeFormat(undefined, {
    timeZone: BALTO_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(date);
}

function formatTime(date: Date): string {
  return new Intl.DateTimeFormat(undefined, { timeZone: BALTO_TIME_ZONE, hour: '2-digit', minute: '2-digit' }).format(date);
}

/**
 * A calendar date in Bern time: "14 Nov", or "14 Nov 2026" with `withYear`.
 * Empty when `at` is not a date.
 */
export function formatDay(at: string, withYear = false): string {
  const date = parse(at);
  if (!date) return '';
  return new Intl.DateTimeFormat(undefined, {
    timeZone: BALTO_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
  }).format(date);
}

/**
 * A moment in the viewer's locale, in Bern time: today "10:02", within the last or next
 * six days "Tue 10:02", further away "14 Nov".
 */
export function formatMoment(at: string, now: Date = new Date()): string {
  const date = parse(at);
  if (!date) return '';
  const dayDiff = bernDay(date) - bernDay(now);
  if (dayDiff === 0) return formatTime(date);
  if (Math.abs(dayDiff) < 7) {
    const weekday = new Intl.DateTimeFormat(undefined, { timeZone: BALTO_TIME_ZONE, weekday: 'short' }).format(date);
    return `${weekday} ${formatTime(date)}`;
  }
  return formatDate(date, now);
}

/**
 * A calendar day the API gave as "YYYY-MM-DD", already in Bern time: "Tue 25 Nov".
 * The noon of that day is formatted, so no time zone can move it to another day.
 */
export function formatCalendarDay(day: string, options: { weekday?: boolean; year?: boolean } = {}): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return '';
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  return new Intl.DateTimeFormat(undefined, {
    timeZone: BALTO_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    ...(options.weekday === false ? {} : { weekday: 'short' }),
    ...(options.year ? { year: 'numeric' } : {}),
  }).format(date);
}

/** A wall-clock time the API gave as "HH:MM" in Bern time: "9:00", "16:30". */
export function formatClockTime(time: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  return match ? `${Number(match[1])}:${match[2]}` : '';
}

/** The size of an MR: "96 lines", "1 line", "1,204 lines". */
export function formatChangedLines(lines: number): string {
  return `${new Intl.NumberFormat('en').format(lines)} ${lines === 1 ? 'line' : 'lines'}`;
}

const STATE_LABELS: Readonly<Record<string, string>> = {
  draft: 'Draft',
  automated_checks: 'Automated checks',
  needs_reviewer: 'Needs reviewer',
  waiting_for_review: 'Waiting for review',
  with_author: 'With author',
  ready_to_merge: 'Ready to merge',
  merged: 'Merged',
  awaiting_verification: 'Awaiting verification',
  closed: 'Closed',
};

/**
 * The name of an MR state as in use-cases section 3: "Waiting for review", "Needs reviewer".
 * A state this version does not know is shown readable, never hidden.
 */
export function stateLabel(state: string): string {
  const known = STATE_LABELS[state];
  if (known) return known;
  const words = state.replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '';
}
