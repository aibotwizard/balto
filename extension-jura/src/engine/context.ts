// JA-10.1: the issue or board the active tab shows, when it is a page of your Jira. Pure.
// A board is named by `rapidView=ID`, or by `/boards/ID` in the path.
import { KEY } from '../shared/catalogue';

const KEY_RE = new RegExp(KEY);

export type Context = { issue: string | null; board: number | null };

export function contextOf(url: string | undefined, base: string): Context {
  const none: Context = { issue: null, board: null };
  if (!url || !(url === base || url.startsWith(`${base}/`) || url.startsWith(`${base}?`))) return none;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return none;
  }
  const browse = /\/browse\/([^/?#]+)$/.exec(u.pathname)?.[1];
  const issue = [browse, u.searchParams.get('selectedIssue')].find((k): k is string => typeof k === 'string' && KEY_RE.test(k)) ?? null;
  const board = [u.searchParams.get('rapidView'), /\/boards\/([0-9]{1,10})(?:\/|$)/.exec(u.pathname)?.[1]].map(Number).find((n) => Number.isInteger(n) && n > 0) ?? null;
  return { issue, board };
}
