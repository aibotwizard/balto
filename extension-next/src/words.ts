// Words and times as members read them (UX foundations, section 8). Every time is Bern time
// (constitution rule 9). Shared by the views and the notifications; no business rule here.
import type { Clock } from './engine/model';

const ZONE = 'Europe/Zurich';

export function duration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 ? `${h} h` : `${h} h ${rest} min`;
}

export function clockText(clock: Clock): string {
  switch (clock.kind) {
    case 'left':
      return `${duration(clock.minutes)} left`;
    case 'late':
      return `${duration(clock.minutes)} past target`;
    case 'since':
      return `for ${duration(clock.minutes)}`;
    default:
      return '';
  }
}

export function timeOfDay(instant: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(instant));
}

export function dayAndTime(instant: string): string {
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, weekday: 'short' }).format(new Date(instant));
  return `${day} ${timeOfDay(instant)}`;
}

export function dateText(instant: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, day: 'numeric', month: 'short' }).format(new Date(instant));
}

/** "just now", "2 min ago", "3 h ago", "on 21 Nov". */
export function ago(instant: string | null, now: string): string {
  if (!instant) return 'never';
  const minutes = Math.floor((Date.parse(now) - Date.parse(instant)) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `on ${dateText(instant)}`;
}

export const firstName = (name: string): string => name.split(/\s+/)[0] ?? name;

export function hostOf(base: string | null): string {
  if (!base) return '';
  try {
    const url = new URL(base);
    return `${url.host}${url.pathname.replace(/\/$/, '')}`;
  } catch {
    return base;
  }
}
