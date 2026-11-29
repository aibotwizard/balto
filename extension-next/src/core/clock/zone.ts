// Time-zone arithmetic on Intl.DateTimeFormat. Pure: every function takes its instant as an argument.

import type { LocalDate, LocalTime, Weekday } from './types';

/** Balto keeps one time for everyone: Bern, Switzerland. Europe/Zurich is its IANA name. */
export const BALTO_ZONE = 'Europe/Zurich';

export type Ymd = { y: number; m: number; d: number };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(zone, f);
  }
  return f;
}

type LocalParts = Ymd & { hh: number; mi: number; ss: number };

function localParts(zone: string, utcMs: number): LocalParts {
  const out: LocalParts = { y: 0, m: 0, d: 0, hh: 0, mi: 0, ss: 0 };
  for (const part of formatterFor(zone).formatToParts(new Date(utcMs))) {
    const n = Number(part.value);
    if (part.type === 'year') out.y = n;
    else if (part.type === 'month') out.m = n;
    else if (part.type === 'day') out.d = n;
    else if (part.type === 'hour') out.hh = n % 24;
    else if (part.type === 'minute') out.mi = n;
    else if (part.type === 'second') out.ss = n;
  }
  return out;
}

/** The zone's offset from UTC at an instant, in milliseconds (positive east of Greenwich). */
export function offsetMs(zone: string, utcMs: number): number {
  const p = localParts(zone, utcMs);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mi, p.ss);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** The calendar day an instant falls on in a zone. */
export function localDateOf(zone: string, utcMs: number): Ymd {
  const p = localParts(zone, utcMs);
  return { y: p.y, m: p.m, d: p.d };
}

/**
 * The instant of a wall-clock time on a calendar day in a zone.
 * A time skipped by the spring change maps to the same time one hour later;
 * a time repeated by the autumn change maps to its second occurrence.
 */
export function localToUtcMs(zone: string, day: Ymd, minutesOfDay: number): number {
  const local = Date.UTC(day.y, day.m - 1, day.d, 0, minutesOfDay);
  const first = local - offsetMs(zone, local);
  return local - offsetMs(zone, first);
}

/** The wall-clock time of an instant in a zone, as "HH:MM". */
export function localTimeOf(zone: string, utcMs: number): LocalTime {
  const p = localParts(zone, utcMs);
  return `${String(p.hh).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
}

/** "YYYY-MM-DD" as a day, or null when it is not a real date. */
export function parseLocalDate(text: LocalDate): Ymd | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const day = { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
  return formatLocalDate(addDays(day, 0)) === text ? day : null;
}

export function addDays(day: Ymd, n: number): Ymd {
  const t = new Date(Date.UTC(day.y, day.m - 1, day.d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

const WEEKDAYS: readonly Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function weekdayOf(day: Ymd): Weekday {
  return WEEKDAYS[new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay()] ?? 'mon';
}

export function formatLocalDate(day: Ymd): LocalDate {
  const pad = (n: number, w: number) => String(n).padStart(w, '0');
  return `${pad(day.y, 4)}-${pad(day.m, 2)}-${pad(day.d, 2)}`;
}

/** Minutes since midnight of "HH:MM", or null when the text is not a time. "24:00" is the end of the day. */
export function parseLocalTime(time: LocalTime): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (m > 59 || h > 24 || (h === 24 && m !== 0)) return null;
  return h * 60 + m;
}
