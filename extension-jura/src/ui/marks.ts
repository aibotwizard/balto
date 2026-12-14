// The marks that are Jura's own (UX section 5): the node of a call, the gate trace, the chain, the
// fingerprint. Each has a shape of its own and words for a screen reader, so none is colour alone
// (JA-14.2).
import { STEPS, stepOf, stepWords } from '../shared/steps';
import { cells, countsOf, type Cell } from '../policy/summary';
import type { Policy } from '../policy/policy';
import type { State } from '../engine/jura';
import { h } from './dom';

export type NodeKind = 'read' | 'change' | 'wait' | 'stop' | 'idle';

/** How a call ended, as a shape: a dot, a diamond, a ring, a ring with a bar. */
export const node = (kind: NodeKind): HTMLElement => h('span', { class: `node ${kind}`, 'aria-hidden': 'true' });

/** The six steps of the gate as ticks: passed, the one that stopped the call, never reached (JA-05.10). */
export function trace(code: string | null | undefined): HTMLElement | null {
  const at = stepOf(code);
  if (!at) return null;
  const index = STEPS.indexOf(at);
  return h('span', { class: 'trace', role: 'img', 'aria-label': `stopped at step ${index + 1} of ${STEPS.length}, ${stepWords(at)}` }, ...STEPS.map((_, i) => h('i', { class: i < index ? '' : i === index ? 'at' : 'un' })));
}

/** The same, opened: the steps by name (Activity). */
export function passage(code: string | null | undefined): HTMLElement | null {
  const at = stepOf(code);
  if (!at) return null;
  const index = STEPS.indexOf(at);
  return h('div', { class: 'passage' }, ...STEPS.map((s, i) => h('div', { class: i < index ? '' : i === index ? 'at' : 'un' }, stepWords(s))));
}

const CELL_WORDS: Record<Cell, string> = { read: 'read', ask: 'asks', hot: 'without asking', off: 'off' };

/** The policy as 24 cells in the catalogue's three groups (JA-06.8). */
export function fingerprint(policy: Policy, big = false): HTMLElement {
  const all = cells(policy);
  const n = countsOf(all);
  const out: HTMLElement[] = [];
  all.forEach((c, i) => {
    if (i > 0 && all[i - 1]?.group !== c.group) out.push(h('i', { class: 'gap' }));
    out.push(h('i', { class: `is-${c.cell}` }));
  });
  return h('span', { class: `fp${big ? ' big' : ''}`, role: 'img', 'aria-label': `${n.read} read, ${n.ask} ask, ${n.hot} without asking, ${n.off} off` }, ...out);
}

/** The fingerprint's count, in words and with the cell each word means. */
export function legend(policy: Policy): HTMLElement {
  const n = countsOf(cells(policy));
  return h('div', { class: 'legend' }, ...(['read', 'ask', 'hot', 'off'] as Cell[]).map((c) => h('span', {}, h('i', { class: `is-${c}`, 'aria-hidden': 'true' }), `${n[c]} ${CELL_WORDS[c]}`)));
}

export type Links3 = { jira: 'ok' | 'bad'; bridge: 'ok' | 'bad'; words: string };

/** The three links as the state says them (JA-02.7). */
export function linksOf(s: State): Links3 {
  const jira = s.health === 'ok' || s.health === 'unknown' ? 'ok' : 'bad';
  const bridge = s.link.state === 'connected' ? 'ok' : 'bad';
  const words = `Jira: ${jira === 'ok' ? 'answers' : s.health === 'not_signed_in' ? 'not signed in' : 'does not answer'}. The gate: this browser. Claude Code: ${bridge === 'ok' ? 'connected' : 'not connected'}.`;
  return { jira, bridge, words };
}

/** The chain: Jira, the gate in this browser, Claude Code in the container. */
export function chain(l: Links3): HTMLElement {
  return h('span', { class: 'chain', 'aria-hidden': 'true' }, h('i', { class: l.jira }), h('u', { class: l.jira }), h('i', { class: 'me' }), h('u', { class: l.bridge }), h('i', { class: l.bridge }));
}
