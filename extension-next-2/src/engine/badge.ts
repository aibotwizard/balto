// X0, the toolbar icon (UX section 2). The number counts the reviews waiting on the member; their own
// MRs are in the popup, not in the number. When an MR the member watches is due soon or past its
// target under the working agreement, the icon turns red, glows, and pulses while they are at work.
import { dayAndTime } from '../words';
import type { ChromeApi } from './chrome';
import type { Board, Level, Stored } from './model';

export const COLOURS = { primary: '#2f5bd3', soon: '#b54708', late: '#b42318', neutral: '#6b7280' } as const;

/** How many frames the alert icon's pulse has (written by build.mjs from icons.mjs). */
export const ALERT_FRAME_COUNT = 4;

export type Badge = { text: string; colour: string; title: string; level: Level; glow: boolean };

export function badgeOf(stored: Stored, board: Board): Badge {
  const { settings, cache } = stored;
  const quiet = { level: 'none' as Level, glow: false };
  if (!settings.base || !settings.me || !settings.mode || cache.failure?.kind === 'not_signed_in') return { ...quiet, text: '!', colour: COLOURS.neutral, title: 'Balto: open to finish setting up' };
  // Outside working hours the icon is calm: nothing is counted and nothing is due (rule 9).
  if (board.offUntil) return { ...quiet, text: '', colour: COLOURS.neutral, title: `Balto: you are off until ${dayAndTime(board.offUntil)}` };
  const n = board.waiting.length;
  const late = board.waiting.filter((v) => v.level === 'late').length;
  const soon = board.waiting.filter((v) => v.level === 'soon').length;
  const myLate = board.mine.filter((v) => v.role === 'author' && v.state === 'waiting_for_review' && v.level === 'late').length;
  const mySoon = board.mine.filter((v) => v.role === 'author' && v.state === 'waiting_for_review' && v.level === 'soon').length;
  const level = board.alert;
  const glow = level === 'soon' || level === 'late';
  const colour = late > 0 ? COLOURS.late : soon > 0 ? COLOURS.soon : COLOURS.primary;
  // The words of UX section 2, with due soon and the member's own MRs added.
  const parts: string[] = [];
  if (n > 0 && late === 0 && soon === 0) parts.push(n === 1 ? '1 review is waiting on you' : `${n} reviews are waiting on you`);
  else if (n > 0) parts.push(`${n} waiting`);
  if (late > 0) parts.push(`${late} past ${late === 1 ? 'its' : 'their'} target`);
  if (soon > 0) parts.push(`${soon} due soon`);
  if (myLate > 0) parts.push(`${myLate === 1 ? '1 of your MRs is' : `${myLate} of your MRs are`} past the target`);
  if (mySoon > 0) parts.push(`${mySoon === 1 ? '1 of your MRs is' : `${mySoon} of your MRs are`} due soon`);
  return { text: n > 0 ? String(n) : '', colour, title: parts.length > 0 ? `Balto: ${parts.join(', ')}` : 'Balto: nothing is waiting on you', level, glow };
}

/** The icon's files for each size: the mark, or one frame of the red alert. */
export function iconPaths(glow: boolean, frame = 0): Record<string, string> {
  return Object.fromEntries([16, 32, 48].map((size) => [String(size), glow ? `/icons/alert-${size}-${frame % ALERT_FRAME_COUNT}.png` : `/icons/icon-${size}.png`]));
}

export async function applyBadge(chrome: ChromeApi, badge: Badge): Promise<void> {
  await chrome.action.setBadgeText({ text: badge.text });
  await chrome.action.setBadgeBackgroundColor({ color: badge.colour });
  await chrome.action.setTitle({ title: badge.title });
  await chrome.action.setIcon({ path: iconPaths(badge.glow) }).catch(() => undefined);
}
