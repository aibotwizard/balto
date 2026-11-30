// The queue of the human in the loop (UX section 13, UC-33 and UC-34): what is the member's move,
// the most pressing first; every open MR counted by stage; and the MRs of one ticket as one item.
// Pure: a function of the board the evaluator made. No model ranks anything (rules 10, 12, 18).
import { ticketLink } from '../gitlab/links';
import type { Board, Level, MrView } from './model';
import { stepsOf, type Step } from './tree';

/** Whose MRs a list and the line of stages are about. */
export type Scope = 'needs' | 'mine' | 'team';

export type Queue = {
  /** The member's decisions, the most pressing first (UC-33). */
  decisions: MrView[];
  /** Every MR of a scope, counted once, by stage (UC-34). */
  stages: Record<Scope, Step[]>;
  /** The MRs shown to the member that are not their move, by stage: numbers, not rows. */
  elsewhere: Step[];
};

/** MRs of one ticket, as one item of a list. An MR that names no ticket is an item alone. */
export type TicketItem = { id: string; ticket: string | null; url: string | null; views: MrView[]; level: Level };

const PRESSING: Level[] = ['none', 'ok', 'soon', 'late'];

/**
 * A decision is an MR the member has to move: a review that waits on them, their own MR that came
 * back or is ready to merge, and their own MR without a reviewer. A draft is not one: its author
 * is still writing it.
 */
export const isDecision = (v: MrView): boolean => !v.draft && v.state !== 'draft' && !v.snoozedUntil && !v.dismissedAt && (v.onMe || (v.role === 'author' && v.state === 'needs_reviewer'));

const left = (v: MrView): number => (v.clock.kind === 'late' ? -v.clock.minutes : v.clock.kind === 'left' ? v.clock.minutes : Number.MAX_SAFE_INTEGER);

/** Past the target, then due soon, then urgent, then the least time left, then the longest held. */
export function byPressing(a: MrView, b: MrView): number {
  const level = (v: MrView) => (v.level === 'late' ? 0 : v.level === 'soon' ? 1 : 2);
  return level(a) - level(b) || Number(b.urgent) - Number(a.urgent) || left(a) - left(b) || b.heldMinutes - a.heldMinutes || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

export function queueOf(board: Board): Queue {
  const all = [...board.waiting, ...board.mine, ...board.needsReviewer, ...board.team];
  const decisions = [...board.waiting, ...board.mine].filter(isDecision).sort(byPressing);
  const keys = new Set(decisions.map((v) => v.key));
  return { decisions, stages: { needs: stepsOf(decisions), mine: stepsOf(board.mine), team: stepsOf(all) }, elsewhere: stepsOf(all.filter((v) => !keys.has(v.key))) };
}

/** The MRs of a list as items, in the order of the list: an item is where its first MR was. */
export function byTicket(views: MrView[], jiraBase: string | null): TicketItem[] {
  const items: TicketItem[] = [];
  const known = new Map<string, TicketItem>();
  for (const view of views) {
    const found = view.ticket ? known.get(view.ticket) : undefined;
    if (found) {
      found.views.push(view);
      if (PRESSING.indexOf(view.level) > PRESSING.indexOf(found.level)) found.level = view.level;
      continue;
    }
    const item: TicketItem = { id: view.ticket ?? view.key, ticket: view.ticket, url: ticketLink(view.ticket, jiraBase), views: [view], level: view.level };
    items.push(item);
    if (view.ticket) known.set(view.ticket, item);
  }
  return items;
}
