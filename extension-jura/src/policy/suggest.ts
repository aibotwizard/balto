// JA-10.3 to JA-10.6: what the open tab suggests adding to the policy. Pure: the view shows what this
// answers (JR-12), and only a click of yours makes the policy `accepted` gives (JR-4).
import { PROJECT } from '../shared/catalogue';
import { boardInScope, projectInScope, type Policy } from './policy';

/** What the active tab shows of your Jira. */
export type Open = { issue: string | null; board: number | null };
/** What Jira lists for you. A board or project it does not list is never suggested. */
export type Known = { projects: readonly { key: string; name: string }[]; boards: readonly { id: number; name: string; project: string | null }[] };

export type Suggestion =
  /** `project` is the board's project when it is out of scope: its issues would stay hidden (JA-05.5). */
  | { kind: 'board'; id: string; board: number; name: string; project: { key: string; name: string } | null }
  | { kind: 'project'; id: string; key: string; name: string; issue: string };

export const QUIET_MAX = 200;
const QUIET = new RegExp(`^(board:[1-9][0-9]{0,9}|project:${PROJECT.replace(/^\^|\$$/g, '')})$`);

/** The suggestions you turned down, as they may be stored: boards and projects only, once each. */
export function normaliseQuiet(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((q): q is string => typeof q === 'string' && QUIET.test(q)))].slice(-QUIET_MAX);
}

/** The one thing to suggest now, or null. The board comes before the issue's project. */
export function suggestion(policy: Policy, open: Open, known: Known, quiet: readonly string[]): Suggestion | null {
  if (open.board !== null && !boardInScope(policy, open.board) && !quiet.includes(`board:${open.board}`)) {
    const board = known.boards.find((b) => b.id === open.board);
    if (board) {
      const out = board.project !== null && !projectInScope(policy, board.project) ? board.project : null;
      return { kind: 'board', id: `board:${board.id}`, board: board.id, name: board.name || `Board ${board.id}`, project: out ? { key: out, name: known.projects.find((p) => p.key === out)?.name ?? out } : null };
    }
  }
  const key = open.issue?.split('-')[0] ?? null;
  if (open.issue && key && !projectInScope(policy, key) && !quiet.includes(`project:${key}`)) {
    const project = known.projects.find((p) => p.key === key);
    if (project) return { kind: 'project', id: `project:${key}`, key, name: project.name || key, issue: open.issue };
  }
  return null;
}

const withProject = (policy: Policy, key: string): Policy => (policy.projects === 'all' || policy.projects.includes(key) ? policy : { ...policy, projects: [...policy.projects, key] });

/** The policy after you accepted a suggestion; `both` adds the board's project too (JA-10.4). */
export function accepted(policy: Policy, s: Suggestion, both: boolean): Policy {
  if (s.kind === 'project') return withProject(policy, s.key);
  const next: Policy = policy.boards === 'all' || policy.boards.includes(s.board) ? policy : { ...policy, boards: [...policy.boards, s.board] };
  return both && s.project ? withProject(next, s.project.key) : next;
}

export const OFFERS_MAX = 4;

/** For Access: the open board first, then the boards of the projects in scope, that are not added yet. */
export function boardOffers(policy: Policy, open: Open, known: Known): { id: number; name: string; open: boolean }[] {
  if (policy.boards === 'all') return [];
  const free = known.boards.filter((b) => !boardInScope(policy, b.id));
  const first = free.filter((b) => b.id === open.board);
  const rest = free.filter((b) => b.id !== open.board && b.project !== null && policy.projects !== 'all' && policy.projects.includes(b.project));
  return [...first, ...rest].slice(0, OFFERS_MAX).map((b) => ({ id: b.id, name: b.name || `Board ${b.id}`, open: b.id === open.board }));
}

/** JA-01.8: the project of the open tab: the one its page names, else its issue's, else its board's; only one Jira lists. */
export function tabProject(open: Open & { project?: string | null }, known: Known): { key: string; name: string } | null {
  const key = open.project ?? open.issue?.split('-')[0] ?? known.boards.find((b) => b.id === open.board)?.project ?? null;
  return (key && known.projects.find((p) => p.key === key)) || null;
}

/**
 * JA-01.8: the projects that match what is typed, in their key or their name, whatever the case. None
 * is left out. Those whose key starts as typed come first, then those whose name does, then the rest;
 * within each, Jira's order.
 */
export function findProjects<P extends { key: string; name: string }>(projects: readonly P[], typed: string): P[] {
  const q = typed.trim().toLowerCase();
  if (!q) return [...projects];
  const rank = (p: P): number => (p.key.toLowerCase().startsWith(q) ? 0 : p.name.toLowerCase().startsWith(q) ? 1 : p.key.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) ? 2 : 3);
  return projects
    .map((p, i) => ({ p, i, r: rank(p) }))
    .filter((x) => x.r < 3)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.p);
}
