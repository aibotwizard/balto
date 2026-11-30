// The Overview (asked for on 30 November 2026): the open MRs as trees. A branch that follows another
// branch hangs under it; every MR says what state it is in and for how long; branches named after
// the same Jira ticket are bound together, and the ticket opens in Jira at the address set in Settings.
import type { Snapshot } from '../../engine/service';
import type { Stage, Step, TicketGroup, TreeNode } from '../../engine/tree';
import { duration } from '../../words';
import { append, clockPill, gitlabLink, h, movePill, pill, statePill } from '../dom';
import { icon } from '../icons';
import { matches } from './home';
import type { AppActions, UiState } from './types';

const STAGE_WORDS: Record<Stage, string> = { draft: 'Draft', checks: 'Pipeline', review: 'Review', author: 'Author', ready: 'Ready' };
const STAGE_HINT: Record<Stage, string> = { draft: 'Draft: no clock runs', checks: 'The pipeline holds it', review: 'With the reviewers, or waiting for one to be set', author: 'Back with its author', ready: 'Approved: ready to merge' };

/**
 * The lifecycle as a line of stages (UC-32 A1): a tick in the stages behind, a wheel in the stage
 * that holds an MR, an empty ring ahead. For a ticket the wheel carries how many MRs are there.
 * The engine says where each stage stands; this only draws it.
 */
function lifeView(steps: Step[], label: string, counts: boolean): HTMLElement {
  return h(
    'ol',
    { class: 'life', 'aria-label': label },
    ...steps.map((step) =>
      h(
        'li',
        { class: `step ${step.at}`, 'aria-current': step.at === 'now' && !counts ? 'step' : null, title: counts && step.count > 0 ? `${step.count} ${step.count === 1 ? 'MR' : 'MRs'} · ${STAGE_HINT[step.stage]}` : STAGE_HINT[step.stage] },
        h(
          'span',
          { class: `stepdot lvl-${step.level}` },
          step.at === 'now' ? h('span', { class: 'wheel' }, icon('wheel', { size: 22 })) : null,
          step.at === 'behind' ? icon('check', { size: 10 }) : null,
          step.at === 'now' && counts ? h('span', { class: 'stepcount' }, String(step.count)) : null,
        ),
        h('span', { class: 'steplabel' }, STAGE_WORDS[step.stage]),
      ),
    ),
  );
}

/** "1 in Pipeline, 2 in Review": where a ticket's MRs are, in words. */
const whereWords = (steps: Step[]): string => steps.filter((s) => s.count > 0).map((s) => `${s.count} in ${STAGE_WORDS[s.stage]}`).join(', ');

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
      gitlabLink(v.links.overview, { class: 'rowlink rowtitle', 'data-fid': `tree|${v.key}:title`, title: 'Open in GitLab' }, a.open, h('b', {}, `!${v.iid} `), v.title),
      h('span', { class: 'small muted branch' }, icon('merge', { size: 12 }), h('code', {}, v.sourceBranch), ' → ', h('code', {}, v.targetBranch), ` · ${v.projectPath}`),
      h(
        'span',
        { class: 'rowfoot' },
        h('button', { type: 'button', class: 'statebtn', 'aria-expanded': open ? 'true' : 'false', title: open ? 'Hide the stages' : 'Show the stages', 'data-fid': `tree|${v.key}:state`, onclick: () => a.toggle(v.key) }, statePill(v), icon(open ? 'up' : 'down', { size: 12 })),
        movePill(v, me),
        // How long it has been in this state, with this holder, in working time.
        v.heldMinutes > 0 ? pill('neutral', 'clock', `for ${duration(v.heldMinutes)}`, 'Working time in this state, with this holder') : null,
        clockPill(v),
        v.pipeline === 'failed' && v.links.pipeline ? gitlabLink(v.links.pipeline, { class: 'pillx late', title: 'Pipeline failed: open it in GitLab' }, a.open, icon('cross', { size: 12 }), 'Pipeline') : null,
        h('span', { class: 'grow' }),
        h('button', { class: 'link small', 'data-fid': `tree|${v.key}:show`, onclick: () => a.show(v.key) }, 'Actions'),
      ),
      open && now >= 0 ? lifeView(node.steps, `!${v.iid}: stage ${now + 1} of ${node.steps.length}, ${STAGE_WORDS[node.steps[now]!.stage]}`, false) : null,
    ),
    children.length > 0 ? h('ul', { class: 'tbranch', role: 'group' }, ...children.map((c) => nodeView(c, s, ui, a))) : null,
  );
}

function groupView(group: TicketGroup, s: Snapshot, ui: UiState, a: AppActions): HTMLElement | null {
  const nodes = group.nodes.filter((n) => keeps(n, ui.filter));
  if (nodes.length === 0) return null;
  const name = group.ticket ?? 'No ticket';
  const title = group.ticket && group.url ? gitlabLink(group.url, { class: 'link ticket', 'data-fid': `ticket|${group.ticket}`, title: `Open ${group.ticket} in Jira` }, a.openUrl, group.ticket, icon('external', { size: 12 })) : h('span', { class: 'ticket' }, name);
  return h('section', { class: 'tgroup', 'aria-label': name }, h('div', { class: 'sect' }, h('h3', {}, title), h('span', { class: 'count' }, `${group.count} ${group.count === 1 ? 'MR' : 'MRs'}`)), lifeView(group.steps, `${name}: ${whereWords(group.steps)}`, true), h('ul', { class: 'tree', role: 'tree', 'aria-label': `Merge requests of ${name}` }, ...nodes.map((n) => nodeView(n, s, ui, a))));
}

export function treeScreen(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const root = h('div', { class: 'stack' }, h('h2', {}, 'Overview'), h('p', { class: 'small muted' }, 'Every open MR Balto shows you, under its Jira ticket. An MR whose branch follows another branch hangs under it. Durations are working time.'));
  const total = s.tree.reduce((n, g) => n + g.count, 0);
  if (total === 0) return append(root, h('p', { class: 'banner' }, 'No MR is open.'));
  append(root, h('label', { class: 'filter' }, icon('search'), h('input', { class: 'field', type: 'search', placeholder: 'Filter: ticket, !131, title, branch, project, author', 'aria-label': 'Filter the overview', value: ui.filter, 'data-fid': 'filter', oninput: (e: Event) => a.setFilter((e.target as HTMLInputElement).value) })));
  const groups = s.tree.map((g) => groupView(g, s, ui, a)).filter((g): g is HTMLElement => g !== null);
  if (groups.length === 0) append(root, h('p', { class: 'banner' }, `Nothing here matches "${ui.filter}".`));
  append(root, ...groups);
  if (!s.jira.url && s.tree.some((g) => g.ticket)) append(root, h('p', { class: 'small muted' }, 'Tickets become links once a Jira address is set. ', h('button', { class: 'link', 'data-fid': 'set-jira', onclick: () => a.go('settings') }, 'Set it in Settings')));
  return root;
}
