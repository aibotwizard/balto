// Words and dates for the calendar screens. Display and navigation only: what a day is, who can
// review and what an entry affects all come from the API.
import { BALTO_TIME_ZONE, formatCalendarDay, formatClockTime, type CalendarGridDay } from '../../design_system';
import type { Schemas } from '../../platform/api';

export type Cell = Schemas['DayCell'];
export type Pattern = Schemas['WorkingPattern'];
export const WEEKDAYS = [
  ['mon', 'Mon'],
  ['tue', 'Tue'],
  ['wed', 'Wed'],
  ['thu', 'Thu'],
  ['fri', 'Fri'],
  ['sat', 'Sat'],
  ['sun', 'Sun'],
] as const;
export type Weekday = (typeof WEEKDAYS)[number][0];

function noon(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12));
}

/** Today's date in Bern, as the API writes dates. Used only to move between weeks and months. */
export function bernToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: BALTO_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function addDays(day: string, n: number): string {
  const date = noon(day);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

export function mondayOf(day: string): string {
  const weekday = noon(day).getUTCDay();
  return addDays(day, weekday === 0 ? -6 : 1 - weekday);
}

export function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, m ?? 1, 0)).getUTCDate();
}

export function monthName(month: string): string {
  return new Intl.DateTimeFormat(undefined, { timeZone: BALTO_TIME_ZONE, month: 'long', year: 'numeric' }).format(noon(month));
}

function spokenDate(day: string): string {
  return new Intl.DateTimeFormat(undefined, { timeZone: BALTO_TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long' }).format(noon(day));
}

export const hours = (from: string, to: string) => `${formatClockTime(from)} to ${formatClockTime(to)}`;

/** What a day is, in a few words. Never why someone is off. */
export function cellText(cell: Cell): string {
  switch (cell.kind) {
    case 'working':
      return cell.from && cell.to ? hours(cell.from, cell.to) : 'Working';
    case 'part_time_off':
      return cell.offFrom && cell.offTo ? `Off ${hours(cell.offFrom, cell.offTo)}` : 'Part of the day off';
    case 'time_off':
      return 'Time off';
    case 'holiday':
      return cell.holidayName ? `Team holiday: ${cell.holidayName}` : 'Team holiday';
    default:
      return 'Not a working day';
  }
}

export function gridDay(cell: Cell, selected = false): CalendarGridDay {
  const text = cellText(cell);
  return {
    day: cell.day,
    kind: cell.kind,
    dayLabel: new Intl.DateTimeFormat(undefined, { timeZone: BALTO_TIME_ZONE, weekday: 'short', day: 'numeric' }).format(noon(cell.day)),
    text,
    spoken: `${spokenDate(cell.day)}, ${cell.kind === 'working' ? `working ${text}` : text.charAt(0).toLowerCase() + text.slice(1)}`,
    selected,
  };
}

/** "Mon to Thu · 9:00 to 17:00", or one line per day when the hours differ. */
export function patternSummary(pattern: Pattern): string {
  const worked = WEEKDAYS.filter(([key]) => pattern[key]);
  if (worked.length === 0) return 'No working days';
  const first = pattern[worked[0]![0]]!;
  const sameHours = worked.every(([key]) => pattern[key]!.from === first.from && pattern[key]!.to === first.to);
  const indexes = worked.map(([key]) => WEEKDAYS.findIndex(([k]) => k === key));
  const consecutive = indexes.every((index, i) => i === 0 || index === indexes[i - 1]! + 1);
  if (sameHours) {
    const days = consecutive && worked.length > 2 ? `${worked[0]![1]} to ${worked[worked.length - 1]![1]}` : worked.map(([, label]) => label).join(', ');
    return `${days} · ${hours(first.from, first.to)}`;
  }
  return worked.map(([key, label]) => `${label} ${hours(pattern[key]!.from, pattern[key]!.to)}`).join(' · ');
}

/** "Tue 25 to Wed 26 Nov", "Tue 25 Nov", or "Tue 25 Nov, 13:00 to 15:00". */
export function rangeText(entry: { startDate: string; endDate: string; startTime: string | null; endTime: string | null }): string {
  const start = formatCalendarDay(entry.startDate);
  if (entry.startDate === entry.endDate) {
    return entry.startTime || entry.endTime ? `${start}, ${hours(entry.startTime ?? '00:00', entry.endTime ?? '24:00')}` : start;
  }
  const end = formatCalendarDay(entry.endDate);
  const from = entry.startTime ? `${start}, ${formatClockTime(entry.startTime)}` : start;
  const to = entry.endTime ? `${end}, ${formatClockTime(entry.endTime)}` : end;
  return `${from} to ${to}`;
}

export const workingDaysText = (n: number) => `${n} working ${n === 1 ? 'day' : 'days'}`;

/** One line of "This affects" for a project left thin (UC-12 step 4, E1). */
export function thinCoverText(item: Schemas['ThinCover']): string {
  const day = formatCalendarDay(item.day);
  return item.reviewers === 0
    ? `Nobody else can review in ${item.projectName} on ${day}. New merge requests will wait in Needs reviewer.`
    : `${item.projectName} has ${item.reviewers} reviewer on ${day}.`;
}
