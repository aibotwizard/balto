// The Overview (asked for on 30 November 2026): the open MRs as trees. An MR whose target branch is
// another open MR's source branch follows it, and hangs under it. The trees are bound together by
// the Jira ticket their branch is named after: "feat/ATK-102-retry" and "fix/ATK-102-typo" are one
// ticket. Pure: a function of the views the evaluator made.
import { ticketLink } from '../gitlab/links';
import type { MrView } from './model';

export type TreeNode = { view: MrView; children: TreeNode[] };

export type TicketGroup = {
  /** The Jira key, or null for MRs that name none. */
  ticket: string | null;
  /** The ticket in Jira, when a Jira address is set. */
  url: string | null;
  nodes: TreeNode[];
  /** How many MRs the group holds, at every depth. */
  count: number;
};

const sizeOf = (node: TreeNode): number => 1 + node.children.reduce((n, c) => n + sizeOf(c), 0);

export function treeOf(views: MrView[], jiraBase: string | null): TicketGroup[] {
  const sorted = [...views].sort((a, b) => (a.projectPath < b.projectPath ? -1 : a.projectPath > b.projectPath ? 1 : a.iid - b.iid));
  const nodes = new Map<string, TreeNode>(sorted.map((view) => [view.key, { view, children: [] }]));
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
    const group = groups.get(id) ?? { ticket, url: ticketLink(ticket, jiraBase), nodes: [], count: 0 };
    group.nodes.push(root);
    group.count += sizeOf(root);
    groups.set(id, group);
  }
  // Tickets in the order of their keys; the MRs that name no ticket come last.
  return [...groups.values()].sort((a, b) => (a.ticket === null ? 1 : b.ticket === null ? -1 : a.ticket.localeCompare(b.ticket, 'en', { numeric: true })));
}
