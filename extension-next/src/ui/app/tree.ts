// The Overview (asked for on 30 November 2026): the member's own open MRs as trees. A branch that follows another
// branch hangs under it; every MR says what state it is in and for how long; branches named after
// the same Jira ticket are bound together, and the ticket opens in Jira at the address set in Settings.
import type { Snapshot } from '../../engine/service';
import type { TicketGroup, TreeNode } from '../../engine/tree';
import { duration } from '../../words';
import { agentTag, append, clockPill, gitlabLink, h, movePill, pill, statePill } from '../dom';
import { icon } from '../icons';
import { lifeView, STAGE_WORDS, whereWords } from '../life';
import { matches } from './home';
import type { AppActions, UiState } from './types';

const keeps = (node: TreeNode, filter: string): boolean => matches(node.view, filter) || node.children.some((c) => keeps(c, filter));

function nodeView(node: TreeNode, s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const v = node.view;
  const me = s.me?.username ?? '';
  const children = node.children.filter((c) => keeps(c, ui.filter));
  const open = ui.openKey === v.key;
  const now = node.steps.findIndex((step) => step.at === 'now');
  return h(
    'li',
    { class: 'tnode', role: 'treeitem', 'aria-expanded': children.length > 0 ? 'true' : null },
    h(
      'div',
      { class: `tcard lvl-${v.level}` },
      h('div', { class: 'thead' }, gitlabLink(v.links.overview, { class: 'rowlink rowtitle', 'data-fid': `tree|${v.key}:title`, title: `${v.title} · open in GitLab` }, a.open, h('b', {}, `!${v.iid} `), v.title), h('button', { class: 'link small', 'data-fid': `tree|${v.key}:show`, onclick: () => a.show(v.key) }, 'Actions')),
      h('span', { class: 'small muted branch', title: `${v.sourceBranch} → ${v.targetBranch} · ${v.projectPath}` }, icon('merge', { size: 12 }), h('code', {}, v.sourceBranch), ' → ', h('code', {}, v.targetBranch), h('span', { class: 'proj' }, ` · ${v.projectPath}`)),
      h(
        'span',
        { class: 'rowfoot' },
        h('button', { type: 'button', class: 'statebtn', 'aria-expanded': open ? 'true' : 'false', title: open ? 'Hide the stages' : 'Show the stages', 'data-fid': `tree|${v.key}:state`, onclick: () => a.toggle(v.key) }, statePill(v), icon(open ? 'up' : 'down', { size: 12 })),
        movePill(v, me),
        // How long it has been in this state, with this holder, in working time.
        v.heldMinutes > 0 ? pill('neutral', 'clock', `for ${duration(v.heldMinutes)}`, 'Working time in this state, with this holder') : null,
        clockPill(v),
        agentTag(v),
        v.pipeline === 'failed' && v.links.pipeline ? gitlabLink(v.links.pipeline, { class: 'pillx late', title: 'Pipeline failed: open it in GitLab' }, a.open, icon('cross', { size: 12 }), 'Pipeline') : null,
      ),
      open && now >= 0 ? lifeView(node.steps, `!${v.iid}: stage ${now + 1} of ${node.steps.length}, ${STAGE_WORDS[node.steps[now]!.stage]}`, { counts: false }) : null,
    ),
    children.length > 0 ? h('ul', { class: 'tbranch', role: 'group' }, ...children.map((c) => nodeView(c, s, ui, a))) : null,
  );
}

function groupView(group: TicketGroup, s: Snapshot, ui: UiState, a: AppActions): HTMLElement | null {
  const nodes = group.nodes.filter((n) => keeps(n, ui.filter));
  if (nodes.length === 0) return null;
  const name = group.ticket ?? 'No ticket';
  const title = group.ticket && group.url ? gitlabLink(group.url, { class: 'link ticket', 'data-fid': `ticket|${group.ticket}`, title: `Open ${group.ticket} in Jira` }, a.openUrl, group.ticket, icon('external', { size: 12 })) : h('span', { class: 'ticket' }, name);
  return h('section', { class: 'tgroup', 'aria-label': name }, h('div', { class: 'sect' }, h('h3', {}, title), h('span', { class: 'count' }, `${group.count} ${group.count === 1 ? 'MR' : 'MRs'}`)), lifeView(group.steps, `${name}: ${whereWords(group.steps)}`, { counts: true }), h('ul', { class: 'tree', role: 'tree', 'aria-label': `Merge requests of ${name}` }, ...nodes.map((n) => nodeView(n, s, ui, a))));
}

export function treeScreen(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const root = h('div', { class: 'stack' }, h('h2', {}, 'Overview'), h('p', { class: 'small muted' }, 'Your own open MRs, under their Jira ticket. A branch that follows another hangs under it.'));
  const total = s.tree.reduce((n, g) => n + g.count, 0);
  if (total === 0) return append(root, h('p', { class: 'banner' }, 'You have no open MRs.'));
  append(root, h('label', { class: 'filter' }, icon('search'), h('input', { class: 'field', type: 'search', placeholder: 'Filter: ticket, !131, title, branch, project, author', 'aria-label': 'Filter the overview', value: ui.filter, 'data-fid': 'filter', oninput: (e: Event) => a.setFilter((e.target as HTMLInputElement).value) })));
  const groups = s.tree.map((g) => groupView(g, s, ui, a)).filter((g): g is HTMLElement => g !== null);
  if (groups.length === 0) append(root, h('p', { class: 'banner' }, `Nothing here matches "${ui.filter}".`));
  append(root, ...groups);
  if (!s.jira.url && s.tree.some((g) => g.ticket)) append(root, h('p', { class: 'small muted' }, 'Tickets become links once a Jira address is set. ', h('button', { class: 'link', 'data-fid': 'set-jira', onclick: () => a.go('settings') }, 'Set it in Settings')));
  return root;
}
