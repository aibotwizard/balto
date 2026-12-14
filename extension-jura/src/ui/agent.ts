// The conversation and the composer (UX section 4): your prompt, Claude's words, each call with how
// it ended, the card of a change that waits, the receipt of a turn, and the line that says what
// Claude may do now. It draws what the service worker answers; it holds no call's arguments and no
// request (JA-08.3).
import { KEY as KEY_PATTERN, isChange, operation } from '../shared/catalogue';
import { countOf } from '../shared/op_words';
import type { BridgeEvent, SessionInfo } from '../shared/protocol';
import { stepOf, stepWords } from '../shared/steps';
import { hasScope, projectInScope, type ConversationMode } from '../policy/policy';
import { accepted, suggestion } from '../policy/suggest';
import { boundary } from '../policy/summary';
import type { PendingView, State } from '../engine/jura';
import { card } from './card';
import { append, h, iconButton, outLink } from './dom';
import { icon } from './icons';
import { markdown, type Links } from './markdown';
import { node, trace } from './marks';
import { isOpen, type Actions, type UiState } from './types';
import { left, spanOf, timeOf, wordsFor } from './words';

export const UNTITLED = 'New conversation';
const KEY = new RegExp(KEY_PATTERN);

export const sessionsOf = (s: State | null): SessionInfo[] => (s?.link.state === 'connected' ? s.link.sessions : []);
export const shown = (ui: UiState): SessionInfo | null => sessionsOf(ui.state).find((x) => x.id === ui.selected) ?? null;
export const modeOfShown = (ui: UiState): ConversationMode => (ui.selected ? (ui.state?.modes[ui.selected] ?? 'plan') : ui.newMode);

/** The links Claude's text may carry: only to your Jira, and to issues in scope (JA-03.6). */
export function linksOf(s: State | null): Links {
  const jira = s?.jira?.base ?? null;
  return { jira, issue: (key) => (jira && s && KEY.test(key) && projectInScope(s.policy, key.split('-')[0] ?? '') ? `${jira}/browse/${key}` : null) };
}

const op = (tool: string) => operation(tool);
const toolWords = (tool: string): string => op(tool)?.words ?? tool;
const isRead = (tool: string): boolean => op(tool)?.group === 'read';

// ---------------------------------------------------------------- a call, as a row

type Outcome = { ok: boolean; note: string; code: string | null };
type Row = { id: string; tool: string; about: string; outcome: Outcome | null };

/** How a stopped call is said: where the gate stopped it, or who said no (JA-05.10). */
function stoppedWords(o: Outcome): string {
  if (o.code === 'denied') return `you ${o.note || 'denied'}`;
  if (o.code === 'expired') return 'nobody answered';
  const step = stepOf(o.code);
  if (!step) return o.note || 'stopped';
  if (step === 'jira') return o.note || 'Jira said no';
  return `stopped at ${stepWords(step)}${o.code === 'plan_mode' ? ' · Plan' : o.code === 'off' ? ' · off' : ''}`;
}

function about(r: Row, links: Links): HTMLElement | null {
  if (!r.about) return null;
  const href = KEY.test(r.about) ? links.issue(r.about) : null;
  return href ? outLink(href, { class: 'key' }, r.about) : h('code', {}, r.about);
}

function callRow(r: Row, links: Links, waits: boolean): HTMLElement {
  const change = !isRead(r.tool);
  const o = r.outcome;
  const state = o === null ? 'waits' : o.ok ? (change ? 'change' : 'read') : 'stopped';
  const end = o === null ? (waits ? 'waits for you' : 'on its way') : o.ok ? (o.note === 'approved' ? 'you approved' : o.note || (change ? 'allowed' : '')) : stoppedWords(o);
  return h(
    'p',
    { class: `step ${state}`, 'data-call': r.id, title: o && !o.ok && o.note ? o.note : null },
    node(o === null ? 'wait' : o.ok ? (change ? 'change' : 'read') : 'stop'),
    h('span', { class: 'what' }, h('b', {}, toolWords(r.tool)), about(r, links)),
    h('span', { class: 'end' }, end, o && !o.ok ? trace(o.code) : null),
  );
}

/** JA-05.11: reads that went through, in a row, are one row that opens. */
function folded(rows: Row[], ui: UiState, a: Actions, links: Links): HTMLElement[] {
  const id = `fold-${rows[0]?.id ?? ''}`;
  const open = isOpen(ui, id);
  const policy = ui.state?.policy;
  const where = policy && policy.projects !== 'all' && policy.projects.length === 1 ? ` in ${policy.projects[0]}` : '';
  const tools = [...new Set(rows.map((r) => r.tool))];
  const counts = tools.length <= 2 ? tools.map((t) => countOf(t, rows.filter((r) => r.tool === t).length)).join(' · ') : `${tools.length} kinds`;
  const head = h(
    'button',
    { type: 'button', class: 'step read fold', 'aria-expanded': String(open), 'data-fid': id, 'data-fold': String(rows.length), onclick: () => a.toggle(id) },
    node('read'),
    h('span', { class: 'what' }, h('b', {}, `Read ${rows.length} things${where}`)),
    h('span', { class: 'end' }, counts, icon(open ? 'down' : 'right', { size: 11 })),
  );
  return open ? [head, h('div', { class: 'steps in' }, ...rows.map((r) => callRow(r, links, false)))] : [head];
}

// ---------------------------------------------------------------- the conversation

type Turn = { at: string | null; reads: number; changes: number; stopped: number };
const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** JA-03.8: what a turn did, in counts, and when. No text. */
function receipt(turn: Turn, done: Extract<BridgeEvent, { kind: 'done' }>): HTMLElement {
  const words = turn.reads + turn.changes + turn.stopped === 0 ? 'no call to Jira' : [count(turn.reads, 'read', 'reads'), count(turn.changes, 'change', 'changes'), ...(turn.stopped ? [`${turn.stopped} stopped`] : [])].join(' · ');
  const took = done.at && turn.at ? new Date(done.at).getTime() - new Date(turn.at).getTime() : null;
  return h('p', { class: 'receipt' }, h('span', {}, done.outcome === 'stopped' ? `Stopped · ${words}` : words), done.at ? h('span', {}, took !== null ? `${timeOf(done.at)} · ${spanOf(took)}` : timeOf(done.at)) : null);
}

export function conversation(ui: UiState, a: Actions): HTMLElement {
  const links = linksOf(ui.state);
  const pending = (ui.state?.pending ?? []).filter((p) => p.session === ui.selected);
  const root = h('div', { class: 'stream', role: 'log', 'aria-label': 'The conversation with Claude', 'data-scroll': 'log', 'data-follow': true });
  const outcomes = new Map<string, Outcome>();
  for (const e of ui.events) if (e.kind === 'outcome') outcomes.set(e.id, { ok: e.ok, note: e.note, code: e.code ?? null });
  const placed = new Set<string>();
  let text = '';
  let run: Row[] = [];
  let turn: Turn = { at: null, reads: 0, changes: 0, stopped: 0 };
  const flushText = () => {
    if (text.trim()) root.append(h('div', { class: 'claude' }, markdown(text, links)));
    text = '';
  };
  /** The calls since Claude's last words: reads that went through fold; the others stand alone. */
  const flushRun = () => {
    const steps = h('div', { class: 'steps' });
    let reads: Row[] = [];
    const flushReads = () => {
      if (reads.length > 1) steps.append(...folded(reads, ui, a, links));
      else reads.forEach((r) => steps.append(callRow(r, links, false)));
      reads = [];
    };
    for (const r of run) {
      if (r.outcome?.ok && isRead(r.tool)) {
        reads.push(r);
        continue;
      }
      flushReads();
      const wait = pending.find((p) => p.id === r.id);
      steps.append(callRow(r, links, !!wait));
      if (wait) {
        steps.append(card(wait, ui, a, links));
        placed.add(wait.id);
      }
    }
    flushReads();
    if (run.length) root.append(steps);
    run = [];
  };
  for (const e of ui.events as BridgeEvent[]) {
    if (e.kind === 'outcome') continue;
    if (e.kind === 'text') {
      flushRun();
      text += e.text;
      continue;
    }
    flushText();
    if (e.kind === 'call') {
      const outcome = outcomes.get(e.id) ?? null;
      const o = op(e.tool);
      if (outcome?.ok && o && isChange(o)) turn.changes += 1;
      else if (outcome?.ok) turn.reads += 1;
      else if (outcome) turn.stopped += 1;
      run.push({ id: e.id, tool: e.tool, about: e.about, outcome });
      continue;
    }
    flushRun();
    if (e.kind === 'prompt') {
      turn = { at: e.at ?? null, reads: 0, changes: 0, stopped: 0 };
      root.append(h('p', { class: 'you', 'aria-label': 'You' }, e.text));
    } else if (e.kind === 'tool') root.append(h('p', { class: 'step stopped' }, node('stop'), h('span', { class: 'what' }, h('b', {}, e.name), e.about ? h('code', {}, e.about) : null), h('span', { class: 'end' }, 'not a Jura tool')));
    else if (e.kind === 'denied') root.append(h('p', { class: 'step stopped' }, node('stop'), h('span', { class: 'what' }, h('b', {}, e.name)), h('span', { class: 'end' }, 'refused by Claude Code')));
    else if (e.kind === 'done') {
      if (e.outcome === 'failed') root.append(h('p', { class: 'turn-failed', role: 'alert' }, `Claude Code failed: ${e.error ?? 'no reason given'}`));
      root.append(receipt(turn, e));
    }
  }
  flushRun();
  flushText();
  // A waiting call whose row was not read yet.
  for (const p of pending) if (!placed.has(p.id)) root.append(card(p, ui, a, links));
  const s = shown(ui);
  if (ui.events.length === 0) root.append(empty(ui, a));
  if (s?.running) root.append(working(ui, pending));
  return root;
}

/** JA-03.9: what is on its way, or that it is your move. */
function working(ui: UiState, pending: PendingView[]): HTMLElement {
  if (pending.length) {
    const since = Math.min(...pending.map((p) => new Date(p.at).getTime()));
    return h('p', { class: 'working', role: 'status' }, h('span', { class: 'spark', 'aria-hidden': 'true' }), 'Waiting for you', h('span', { class: 't', 'data-since': String(since), 'data-prefix': `${pending.length > 1 ? `${pending.length} cards · ` : ''}Claude holds · ` }, pending.length > 1 ? `${pending.length} cards · ` : '', `Claude holds · ${left(ui.now - since)}`));
  }
  const ended = new Set(ui.events.filter((e) => e.kind === 'outcome').map((e) => (e as Extract<BridgeEvent, { kind: 'outcome' }>).id));
  const open = [...ui.events].reverse().find((e): e is Extract<BridgeEvent, { kind: 'call' }> => e.kind === 'call' && !ended.has(e.id));
  const last = ui.events[ui.events.length - 1];
  const words = open ? `${toolWords(open.tool)}…` : last?.kind === 'text' ? 'Claude is writing…' : 'Claude is working…';
  return h('p', { class: 'working shimmer', role: 'status' }, h('span', { class: 'spark', 'aria-hidden': 'true' }), words);
}

/** An empty conversation: the bounds first, then where to start (JA-11.4). */
function empty(ui: UiState, a: Actions): HTMLElement {
  const s = ui.state;
  const plan = modeOfShown(ui) === 'plan';
  const policy = s?.policy;
  const one = policy && policy.projects !== 'all' && policy.projects.length === 1 ? policy.projects[0] : null;
  const where = !policy ? 'your Jira' : one ? (ui.lists?.projects.find((p) => p.key === one)?.name ?? one) : policy.projects === 'all' ? 'your Jira' : `your ${policy.projects.length} projects`;
  const open = s && ui.context.issue && linksOf(s).issue(ui.context.issue) ? ui.context.issue : null;
  return h(
    'div',
    { class: 'hello' },
    h('h3', {}, `What should Claude look at in ${where}?`),
    h('p', {}, plan ? 'This conversation is in Plan. Claude reads and proposes; nothing changes in Jira.' : 'This conversation is in Act. Changes follow what you set under Access.'),
    open && !ui.chips.issue ? h('div', { class: 'open-tab' }, h('span', { class: 'key' }, open), h('span', { class: 'note' }, 'is open in your tab'), h('button', { type: 'button', class: 'btn', 'data-fid': 'ask-open', onclick: () => a.attach('issue') }, 'Ask about it')) : null,
    s?.prompts.length
      ? h('div', { class: 'starters', role: 'group', 'aria-label': 'Kept prompts' }, ...s.prompts.slice(0, 6).map((p, i) => h('button', { type: 'button', class: 'starter', 'data-fid': `starter-${i}`, onclick: () => a.usePrompt(p) }, h('code', { 'aria-hidden': 'true' }, '/'), h('span', {}, p.name), icon('right', { size: 12 }))))
      : null,
  );
}

// ---------------------------------------------------------------- what the open tab suggests

/**
 * JA-10.3 to JA-10.6: the board or project of the open tab that the agent may not use yet, offered
 * above the prompt. What to suggest is the policy module's answer; nothing is added without the click.
 */
function suggested(ui: UiState, a: Actions): HTMLElement | null {
  const s = ui.state;
  if (!s || !ui.lists) return null;
  const found = suggestion(s.policy, ui.context, ui.lists, s.settings.quiet);
  if (!found) return null;
  const add = (both: boolean) => a.setPolicy(accepted(s.policy, found, both));
  const notNow = h('button', { class: 'btn quiet', type: 'button', 'data-fid': 'suggest-not-now', title: 'Do not suggest this again. You can still add it under Access.', onclick: () => a.settings({ ...s.settings, quiet: [...s.settings.quiet, found.id] }) }, 'Not now');
  if (found.kind === 'project')
    return h(
      'section',
      { class: 'suggest', 'aria-label': `Suggestion: add project ${found.key}`, 'data-suggest': found.id },
      icon('issue', { size: 16 }),
      h('div', { class: 'suggest-words' }, h('p', {}, h('b', {}, found.issue), ' is open in your tab. Its project ', h('b', {}, found.name), ` (${found.key}) is not in scope, so Claude cannot read it.`)),
      h('div', { class: 'acts' }, h('button', { class: 'btn go', type: 'button', 'data-fid': 'suggest-add', disabled: ui.busy, onclick: () => add(false) }, `Add ${found.key}`), notNow),
    );
  return h(
    'section',
    { class: 'suggest', 'aria-label': `Suggestion: add the board ${found.name}`, 'data-suggest': found.id },
    icon('board', { size: 16 }),
    h(
      'div',
      { class: 'suggest-words' },
      h('p', {}, 'The board ', h('b', {}, found.name), ' is open in your tab. Claude cannot use it yet.'),
      found.project ? h('p', { class: 'small' }, `Its project ${found.project.name} (${found.project.key}) is not in scope either: without it, Claude sees the board but none of its issues.`) : null,
    ),
    h(
      'div',
      { class: 'acts' },
      found.project ? h('button', { class: 'btn go', type: 'button', 'data-fid': 'suggest-add-both', disabled: ui.busy, onclick: () => add(true) }, `Add board and ${found.project.key}`) : null,
      h('button', { class: found.project ? 'btn' : 'btn go', type: 'button', 'data-fid': 'suggest-add', disabled: ui.busy, onclick: () => add(false) }, found.project ? 'Board only' : 'Add board'),
      notNow,
    ),
  );
}

// ---------------------------------------------------------------- the composer (UX section 4.3)

function modeSwitch(ui: UiState, a: Actions): HTMLElement {
  const mode = modeOfShown(ui);
  const option = (m: ConversationMode, word: string, title: string) => h('button', { type: 'button', class: mode === m ? 'on' : '', 'aria-pressed': String(mode === m), title, 'data-fid': `mode-${m}`, onclick: () => a.setMode(m) }, word);
  return h('div', { class: 'mode', role: 'group', 'aria-label': 'Plan or Act' }, option('plan', 'Plan', 'Plan: Claude reads and proposes; every change is refused. Shift with Tab switches.'), option('act', 'Act', 'Act: changes follow what you set under Access. Shift with Tab switches.'));
}

function chips(ui: UiState, a: Actions): HTMLElement[] {
  const items: HTMLElement[] = [];
  const attached = (kind: 'issue' | 'board', words: string) => h('span', { class: 'chip' }, icon(kind, { size: 12 }), words, h('button', { type: 'button', class: 'chip-x', 'aria-label': `Remove ${words}`, onclick: () => a.detach(kind) }, icon('cross', { size: 10 })));
  const offer = (kind: 'issue' | 'board', words: string, value: string) => h('button', { type: 'button', class: 'chip offer', 'data-fid': `attach-${kind}`, title: `Tell Claude about the ${kind} of the open tab`, onclick: () => a.attach(kind) }, icon('plus', { size: 10 }), words, ' ', h('code', {}, value));
  if (ui.chips.issue) items.push(attached('issue', ui.chips.issue));
  else if (ui.context.issue) items.push(offer('issue', 'This issue', ui.context.issue));
  if (ui.chips.board) items.push(attached('board', `Board ${ui.chips.board}`));
  else if (ui.context.board) items.push(offer('board', 'This board', String(ui.context.board)));
  return items;
}

/** JA-11.2: "/" in an empty field lists the kept prompts. */
function slashList(ui: UiState, a: Actions): HTMLElement | null {
  const draft = ui.drafts[ui.selected ?? ''] ?? '';
  if (!draft.startsWith('/') || draft.includes('\n')) return null;
  const query = draft.slice(1).toLowerCase();
  const prompts = (ui.state?.prompts ?? []).filter((p) => p.name.toLowerCase().includes(query));
  return h(
    'div',
    { class: 'slash', role: 'listbox', 'aria-label': 'Kept prompts' },
    prompts.length ? null : h('p', { class: 'note' }, 'No kept prompt matches. Keep one with … then "Keep this prompt".'),
    ...prompts.map((p, i) => h('button', { type: 'button', role: 'option', class: 'slash-item', 'data-fid': `slash-${i}`, onclick: () => a.usePrompt(p) }, h('b', {}, p.name), h('span', { class: 'note' }, p.text.slice(0, 90)))),
  );
}

/** JA-06.9: what Claude may do now, in words, one click from changing it. */
function boundaryLine(ui: UiState, a: Actions): HTMLElement | null {
  const s = ui.state;
  if (!s) return null;
  const b = boundary(s.policy, modeOfShown(ui), ui.selected ? (s.trusted[ui.selected] ?? []) : []);
  return h(
    'button',
    { type: 'button', class: `bound ${b.heat}`, 'data-fid': 'scope', 'data-heat': b.heat, title: 'What Claude may see and do now. Click to change it under Access.', onclick: () => a.go('access') },
    h('span', { class: 'heat', 'aria-hidden': 'true' }),
    h('span', { class: 'where' }, b.where),
    h('span', { class: 'what' }, ...b.what.map((p) => (p.strong ? h('b', {}, p.text) : p.text))),
    icon('right', { size: 12 }),
  );
}

export function composer(ui: UiState, a: Actions): HTMLElement {
  const s = ui.state;
  const policy = s?.policy;
  const running = shown(ui)?.running === true;
  const waiting = (s?.pending ?? []).filter((p) => p.session === ui.selected).length;
  const off = !policy || !hasScope(policy);
  const field = h('textarea', {
    class: 'input',
    name: 'prompt',
    rows: 2,
    placeholder: off ? 'Choose a project under Access first.' : waiting ? (waiting > 1 ? 'Answer the cards, or stop the turn.' : 'Answer the card, or stop the turn.') : running ? 'Claude is working. Write the next prompt meanwhile.' : 'Ask about Jira, or type / for a kept prompt',
    disabled: off,
    'aria-label': 'Prompt for Claude',
    'data-fid': 'prompt',
    value: ui.drafts[ui.selected ?? ''] ?? '',
    oninput: (e: Event) => a.draft((e.target as HTMLTextAreaElement).value),
    onkeydown: (e: Event) => {
      const key = e as KeyboardEvent;
      // Shift with Tab switches Plan and Act, as in Claude Code.
      if (key.key === 'Tab' && key.shiftKey) {
        key.preventDefault();
        a.setMode(modeOfShown(ui) === 'plan' ? 'act' : 'plan');
        return;
      }
      // JA-08.12: Enter here sends a prompt; it never answers a card.
      if (key.key !== 'Enter' || key.shiftKey || key.isComposing || key.metaKey || key.ctrlKey) return;
      key.preventDefault();
      a.send();
    },
  });
  return h(
    'div',
    { class: 'composer' },
    slashList(ui, a),
    boundaryLine(ui, a),
    field,
    h(
      'div',
      { class: 'bar' },
      h('div', { class: 'bar-start' }, ...chips(ui, a)),
      modeSwitch(ui, a),
      running
        ? iconButton('stop', waiting ? 'Stop. The calls that wait are withdrawn.' : 'Stop', { class: 'send stop', 'data-fid': 'stop', onclick: () => a.stop() })
        : iconButton('up', 'Send. Enter sends, Shift with Enter is a new line.', { class: 'send', disabled: ui.busy || off, 'data-fid': 'send', onclick: () => a.send() }),
    ),
  );
}

/** Approvals that wait in other conversations: one line above the conversation. */
function elsewhere(ui: UiState, a: Actions): HTMLElement | null {
  const others = (ui.state?.pending ?? []).filter((p) => p.session !== ui.selected);
  if (!others.length) return null;
  const first = others[0]!;
  return h('button', { type: 'button', class: 'banner', 'data-fid': 'elsewhere', onclick: () => a.select(first.session) }, icon('hand', { size: 14 }), `${others.length} ${others.length === 1 ? 'approval waits' : 'approvals wait'} in another conversation. Show it`);
}

export function agentScreen(ui: UiState, a: Actions): HTMLElement {
  const error = ui.error ? h('p', { class: 'error', role: 'alert' }, wordsFor(ui.error.code, ui.error.say)) : null;
  return append(h('div', { class: 'agent' }), elsewhere(ui, a), conversation(ui, a), suggested(ui, a), error, composer(ui, a));
}
