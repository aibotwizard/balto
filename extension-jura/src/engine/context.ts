// What the active tab's address says. Pure.
// JA-10.1: the issue or board it shows, when it is a page of your Jira. A board is named by
// `rapidView=ID`, or by `/boards/ID` in the path.
// JA-01.6: before a Jira is set up, whether the tab is a page of one, where that Jira is, and the
// project the page names.
import { KEY, PROJECT } from '../shared/catalogue';

const KEY_RE = new RegExp(KEY);
const PROJECT_RE = new RegExp(PROJECT);

export type Context = { issue: string | null; board: number | null };
/** A Jira seen in a tab: its address with the context path, and what the page names. */
export type Found = { base: string; project: string | null; board: number | null };
/** What the side panel is told of the active tab: `found` only while no Jira is set up. */
export type Seen = Context & { project: string | null; found: Found | null };

const parsed = (url: string | undefined): URL | null => {
  try {
    return url ? new URL(url) : null;
  } catch {
    return null;
  }
};
const issueOf = (u: URL): string | null => {
  const browse = /\/browse\/([^/?#]+)$/.exec(u.pathname)?.[1];
  return [browse, u.searchParams.get('selectedIssue')].find((k): k is string => typeof k === 'string' && KEY_RE.test(k)) ?? null;
};
const boardOf = (u: URL): number | null => [u.searchParams.get('rapidView'), /\/boards\/([0-9]{1,10})(?:\/|$)/.exec(u.pathname)?.[1]].map(Number).find((n) => Number.isInteger(n) && n > 0) ?? null;

export function contextOf(url: string | undefined, base: string): Context {
  const none: Context = { issue: null, board: null };
  if (!url || !(url === base || url.startsWith(`${base}/`) || url.startsWith(`${base}?`))) return none;
  const u = parsed(url);
  return u ? { issue: issueOf(u), board: boardOf(u) } : none;
}

/** A context path has at most this many parts (JA-01.1). */
const CONTEXT_PARTS = 2;

/**
 * JA-01.6: the Jira a tab shows, read from its address alone. The pages known: an issue or a project
 * (`/browse/KEY-1`, `/browse/KEY`, `/projects/KEY/…`), a page of `/secure/` that ends in `.jspa`
 * (a board, a dashboard), and a search (`/issues/` with a query or a filter). What stands before
 * that part is the context path. It is a guess until Jira answers the check (JA-01.3).
 */
export function jiraPage(url: string | undefined): Found | null {
  const u = parsed(url);
  if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  const named = (key: string | null | undefined): string | null => (key && PROJECT_RE.test(key) ? key : null);
  for (let i = 0; i < parts.length && i <= CONTEXT_PARTS; i += 1) {
    const next = parts[i + 1] ?? '';
    const last = parts[parts.length - 1] ?? '';
    // null: a Jira page that names no project. undefined: not a part that says "Jira".
    let project: string | null | undefined;
    if (parts[i] === 'browse' && i + 2 === parts.length) project = KEY_RE.test(next) ? named(next.split('-')[0]) : (named(next) ?? undefined);
    else if (parts[i] === 'projects') project = named(next) ?? undefined;
    else if (parts[i] === 'secure' && i + 2 === parts.length && last.endsWith('.jspa')) project = named(u.searchParams.get('projectKey'));
    else if (parts[i] === 'issues' && i + 1 === parts.length && (u.searchParams.has('jql') || u.searchParams.has('filter'))) project = named(/\bproject\s*=\s*"?([A-Z][A-Z0-9_]*)"?/.exec(u.searchParams.get('jql') ?? '')?.[1]);
    if (project === undefined) continue;
    if (!parts.slice(0, i).every((p) => /^[A-Za-z0-9._~-]+$/.test(p))) return null;
    return { base: `${u.origin}${parts.slice(0, i).map((p) => `/${p}`).join('')}`, project: project ?? named(issueOf(u)?.split('-')[0]), board: boardOf(u) };
  }
  return null;
}

/** JA-01.7: the project a page of your Jira names, or null. */
export function projectOf(url: string | undefined, base: string): string | null {
  const page = jiraPage(url);
  return page && page.base === base ? page.project : null;
}
