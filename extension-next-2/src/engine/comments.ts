// UC-09 A6: the open comments on the member's own MRs. A comment here is a thread GitLab lets be
// resolved, started by someone other than the member, not resolved yet. Balto counts them and keeps
// their ids, never their text (rule 2). Pure: a function of what was read and of the board.
import type { CommentThread } from '../gitlab/port';
import type { Board, Cache, KnownThread } from './model';

/** What Balto keeps of the threads of the member's MR: those someone else started, as id and whether resolved. */
export function othersThreads(threads: CommentThread[], me: string): KnownThread[] {
  return threads.filter((t) => t.startedBy !== me).map(({ id, resolved }) => ({ id, resolved }));
}

/**
 * For each MR the member wrote that is in their lists, and whose threads were read, the ids of its
 * open comments now. A dismissed MR is in no list, so it has none (UC-31).
 */
export function openComments(board: Board, threads: Cache['threads']): Record<string, string[]> {
  const open: Record<string, string[]> = {};
  for (const view of board.mine) {
    const known = threads[view.key];
    if (view.role !== 'author' || !known) continue;
    open[view.key] = known.threads.filter((t) => !t.resolved).map((t) => t.id);
  }
  return open;
}

/** The open comments the Inbox has not told yet, for each MR that has any. */
export function newComments(open: Record<string, string[]>, told: Record<string, string[]>): Record<string, string[]> {
  return Object.fromEntries(Object.entries(open).flatMap(([key, ids]) => {
    const fresh = ids.filter((id) => !(told[key] ?? []).includes(id));
    return fresh.length > 0 ? [[key, fresh]] : [];
  }));
}

/** The number on the Inbox's "Comments" filter: every open comment on the member's MRs. */
export const commentCount = (open: Record<string, string[]>): number => Object.values(open).reduce((n, ids) => n + ids.length, 0);

/** The words of a comment entry: how many are new. */
export const commentEvent = (fresh: number): string => (fresh === 1 ? '1 new unresolved comment' : `${fresh} new unresolved comments`);
