// The Overview (asked for on 30 November 2026): the open MRs as trees. An MR whose target branch is
// another open MR's source branch follows it, and hangs under it. The trees are bound together by
// the Jira ticket their branch is named after: "feat/ATK-102-retry" and "fix/ATK-102-typo" are one
// ticket. Pure: a function of the views the evaluator made.
import { ticketLink } from '../gitlab/links';
import type { Level, MrView } from './model';

/**
 * The lifecycle of an MR as the Overview draws it (UC-32 A1): five stages, always in this order.
 * "review" holds an MR that needs a reviewer and one that waits for its review; "author" one that
 * went back to its author. An MR can go from "author" to "review" again: the stages say where it
 * stands now, not what it went through.
 */
export const STAGES = ['draft', 'checks', 'review', 'author', 'ready'] as const;
export type Stage = (typeof STAGES)[number];

export type Step = {
  stage: Stage;
  /** Behind every MR counted, holding at least one of them, or ahead. */
  at: 'behind' | 'now' | 'ahead';
  /** How many of the MRs are in this stage. */
  count: number;
  /** The most pressing clock of the MRs in this stage. */
  level: Level;
};

export type TreeNode = { view: MrView; children: TreeNode[]; steps: Step[] };

export type TicketGroup = {
  /** The Jira key, or null for MRs that name none. */
  ticket: string | null;
  /** The ticket in Jira, when a Jira address is set. */
  url: string | null;
  nodes: TreeNode[];
  /** How many MRs the group holds, at every depth. */
  count: number;
  /** Where the ticket's MRs stand in the lifecycle, at every depth. */
  steps: Step[];
};

const STAGE_OF: Partial<Record<MrView['state'], Stage>> = { draft: 'draft', automated_checks: 'checks', needs_reviewer: 'review', waiting_for_review: 'review', with_author: 'author', ready_to_merge: 'ready' };
const PRESSING: Level[] = ['none', 'ok', 'soon', 'late'];

/** The stage an MR is in; null for one that is merged or closed, which the Overview does not list. */
export const stageOf = (view: Pick<MrView, 'state' | 'draft'>): Stage | null => (view.draft ? 'draft' : (STAGE_OF[view.state] ?? null));

/** Where these MRs stand: one MR for a card, all the MRs of a ticket for its heading. */
export function stepsOf(views: MrView[]): Step[] {
  const steps: Step[] = STAGES.map((stage) => ({ stage, at: 'ahead', count: 0, level: 'none' }));
  for (const view of views) {
    const step = steps.find((s) => s.stage === stageOf(view));
    if (!step) continue;
    step.count += 1;
    step.at = 'now';
    if (PRESSING.indexOf(view.level) > PRESSING.indexOf(step.level)) step.level = view.level;
  }
  const first = steps.findIndex((s) => s.at === 'now');
  steps.forEach((step, i) => {
    if (i < first) step.at = 'behind';
  });
  return steps;
}

const viewsOf = (node: TreeNode): MrView[] => [node.view, ...node.children.flatMap(viewsOf)];

const sizeOf = (node: TreeNode): number => 1 + node.children.reduce((n, c) => n + sizeOf(c), 0);

export function treeOf(views: MrView[], jiraBase: string | null): TicketGroup[] {
  const sorted = [...views].sort((a, b) => (a.projectPath < b.projectPath ? -1 : a.projectPath > b.projectPath ? 1 : a.iid - b.iid));
  const nodes = new Map<string, TreeNode>(sorted.map((view) => [view.key, { view, children: [], steps: stepsOf([view]) }]));
  const bySource = new Map<string, TreeNode>();
  for (const node of nodes.values()) bySource.set(`${node.view.projectPath}\n${node.view.sourceBranch}`, node);
  const roots: TreeNode[] = [];
  for (const node of nodes.values()) {
    const parent = bySource.get(`${node.view.projectPath}\n${node.view.targetBranch}`);
    // Two branches that target each other would loop: such an MR stays a root.
    let loops = parent === node;
    for (let up = parent, steps = 0; up && !loops && steps < nodes.size; steps += 1) {
      up = bySource.get(`${up.view.projectPath}\n${up.view.targetBranch}`);
      if (up === node) loops = true;
    }
    if (parent && !loops) parent.children.push(node);
    else roots.push(node);
  }
  const groups = new Map<string, TicketGroup>();
  for (const root of roots) {
    const ticket = root.view.ticket;
    const id = ticket ?? '';
    const group = groups.get(id) ?? { ticket, url: ticketLink(ticket, jiraBase), nodes: [], count: 0, steps: stepsOf([]) };
    group.nodes.push(root);
    group.count += sizeOf(root);
    group.steps = stepsOf([...group.nodes.flatMap(viewsOf)]);
    groups.set(id, group);
  }
  // Tickets in the order of their keys; the MRs that name no ticket come last.
  return [...groups.values()].sort((a, b) => (a.ticket === null ? 1 : b.ticket === null ? -1 : a.ticket.localeCompare(b.ticket, 'en', { numeric: true })));
}
