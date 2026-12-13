// The Agent tab (UX section 4): the conversation, its call rows and approval cards, and the composer.
// It draws what the service worker answers; it holds no call's arguments and no request (JA-08.3).
import { operation } from '../shared/catalogue';
import type { BridgeEvent, SessionInfo } from '../shared/protocol';
import { changesAllowed, hasScope, projectInScope, scopeWords, type ConversationMode } from '../policy/policy';
import { accepted, suggestion } from '../policy/suggest';
import type { PendingView, State } from '../engine/jura';
import { append, h, iconButton, outLink } from './dom';
import { icon } from './icons';
import { markdown, type Links } from './markdown';
import { menuView } from './menu';
import type { Actions, UiState } from './types';
import { left, wordsFor } from './words';

export const AGENT_MENU = 'agent-menu';
const UNTITLED = 'New conversation';
const KEY = /^[A-Z][A-Z0-9_]{0,49}-[1-9][0-9]{0,9}$/;

export const sessionsOf = (s: State | null): SessionInfo[] => (s?.link.state === 'connected' ? s.link.sessions : []);
export const shown = (ui: UiState): SessionInfo | null => sessionsOf(ui.state).find((x) => x.id === ui.selected) ?? null;
export const modeOfShown = (ui: UiState): ConversationMode => (ui.selected ? (ui.state?.modes[ui.selected] ?? 'plan') : ui.newMode);

/** The links Claude's text may carry: only to your Jira, and to issues in scope (JA-03.6). */
export function linksOf(s: State | null): Links {
  const jira = s?.jira?.base ?? null;
  return { jira, issue: (key) => (jira && s && KEY.test(key) && projectInScope(s.policy, key.split('-')[0] ?? '') ? `${jira}/browse/${key}` : null) };
}

const toolWords = (tool: string): string => operation(tool)?.words ?? tool;

// ---------------------------------------------------------------- the approval card (JA-08)

function card(p: PendingView, ui: UiState, a: Actions, links: Links): HTMLElement {
  const pending = ui.state?.pending ?? [];
  const alike = pending.filter((x) => x.session === p.session && x.tool === p.tool);
  const index = alike.findIndex((x) => x.id === p.id) + 1;
  const pv = p.preview;
  const ms = new Date(p.expires).getTime() - ui.now;
  const href = pv?.issue ? links.issue(pv.issue.key) : null;
  const denying = ui.denying === p.id;
  return h(
    'section',
    { class: `approval${p.askOnly ? ' ask-only' : ''}`, 'aria-label': `Needs your approval: ${p.words}`, 'data-approval': p.id },
    h('header', {}, h('span', { class: 'approval-kicker' }, icon('hand', { size: 14 }), 'Needs your approval'), alike.length > 1 ? h('span', { class: 'muted small' }, `${index} of ${alike.length}`) : null),
    h('h4', {}, pv?.title ?? p.words),
    pv?.issue ? h('p', { class: 'approval-issue' }, href ? outLink(href, { class: 'key' }, pv.issue.key) : h('b', {}, pv.issue.key), ' ', pv.issue.summary) : null,
    pv && pv.lines.length
      ? h(
          'dl',
          { class: 'changes' },
          ...pv.lines.flatMap((l) => [
            h('dt', {}, l.label),
            h('dd', {}, l.before !== null ? h('span', { class: 'before' }, l.before) : null, l.before !== null ? h('span', { class: 'arrow', 'aria-label': 'becomes' }, '→') : null, h('span', { class: 'after' }, l.after)),
          ]),
        )
      : null,
    pv?.text ? h('div', { class: 'approval-text' }, h('span', { class: 'small muted' }, pv.text.label), h('pre', {}, pv.text.value)) : null,
    pv?.request ? h('div', { class: 'approval-text' }, h('span', { class: 'small muted' }, 'The whole request'), h('pre', {}, `${pv.request.method} ${pv.request.path}${pv.request.query ? `?${pv.request.query}` : ''}${pv.request.body ? `\n\n${pv.request.body}` : ''}`)) : null,
    p.reason === 'cap' ? h('p', { class: 'small muted' }, 'This turn has made as many changes as Access allows without asking, so the rest ask.') : null,
    p.askOnly ? h('p', { class: 'small muted' }, 'This always asks: it cannot be allowed.') : null,
    denying
      ? h(
          'div',
          { class: 'deny-row' },
          h('input', { class: 'field', type: 'text', placeholder: 'Why not? Claude reads this (optional)', 'aria-label': 'Reason', 'data-fid': `deny-${p.id}`, maxlength: 500, onkeydown: (e: Event) => ((e as KeyboardEvent).key === 'Enter' ? a.deny(p.id, (e.target as HTMLInputElement).value) : (e as KeyboardEvent).key === 'Escape' ? a.denying(null) : undefined) }),
          h('button', { class: 'btn danger', type: 'button', 'data-fid': `deny-send-${p.id}`, onclick: (e: Event) => a.deny(p.id, ((e.target as HTMLElement).closest('.deny-row')?.querySelector('input') as HTMLInputElement | null)?.value ?? '') }, 'Deny'),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => a.denying(null) }, 'Back'),
        )
      : h(
          'div',
          { class: 'approval-actions' },
          h('button', { class: 'btn primary', type: 'button', 'data-fid': `approve-${p.id}`, disabled: ui.busy, onclick: () => a.approve(p.id) }, 'Approve'),
          h('button', { class: 'btn', type: 'button', 'data-fid': `deny-${p.id}`, onclick: () => a.denying(p.id) }, 'Deny'),
          h('span', { class: 'grow' }),
          !p.askOnly && alike.length > 1 ? h('button', { class: 'btn ghost', type: 'button', 'data-fid': `approve-all-${p.id}`, disabled: ui.busy, onclick: () => a.approve(p.id, { all: true }) }, `Approve all ${alike.length}`) : null,
          !p.askOnly ? h('button', { class: 'btn ghost small', type: 'button', title: `Allow "${p.words}" in this conversation without asking, until it is closed`, 'data-fid': `trust-${p.id}`, disabled: ui.busy, onclick: () => a.approve(p.id, { trust: true }) }, "Approve, don't ask again here") : null,
        ),
    ms < 60_000 ? h('p', { class: 'expires small', role: 'timer' }, `Expires in ${left(ms)}`) : null,
  );
}

// ---------------------------------------------------------------- the conversation

type Row = { kind: 'call'; id: string; tool: string; about: string; outcome: { ok: boolean; note: string } | null };

function callRow(r: Row): HTMLElement {
  const state = r.outcome === null ? 'waiting' : r.outcome.ok ? 'ok' : 'refused';
  return h(
    'p',
    { class: `call ${state}`, 'data-call': r.id },
    h('span', { class: 'dot', 'aria-hidden': 'true' }),
    h('b', {}, toolWords(r.tool)),
    r.about ? h('code', {}, r.about) : null,
    r.outcome?.note ? h('span', { class: 'note' }, r.outcome.note) : r.outcome === null ? h('span', { class: 'note' }, 'waiting') : null,
  );
}

/** Calls of the same operation in a row, all ended well, fold into one row (UX 4.1). */
function folded(rows: Row[]): HTMLElement {
  const first = rows[0]!;
  return h(
    'details',
    { class: 'calls' },
    h('summary', {}, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('b', {}, toolWords(first.tool)), h('span', { class: 'note' }, `${rows.length} calls`)),
    ...rows.map(callRow),
  );
}

export function conversation(ui: UiState, a: Actions): HTMLElement {
  const links = linksOf(ui.state);
  const pending = (ui.state?.pending ?? []).filter((p) => p.session === ui.selected);
  const root = h('div', { class: 'log', role: 'log', 'aria-label': 'The conversation with Claude', 'data-scroll': 'log' });
  const outcomes = new Map<string, { ok: boolean; note: string }>();
  for (const e of ui.events) if (e.kind === 'outcome') outcomes.set(e.id, { ok: e.ok, note: e.note });
  const placed = new Set<string>();
  let text = '';
  let run: Row[] = [];
  const flushText = () => {
    if (text.trim()) root.append(h('div', { class: 'claude-text' }, markdown(text, links)));
    text = '';
  };
  /** Three or more calls in a row that went through fold; a refused or waiting one keeps its own row. */
  const flushRun = () => {
    let ok: Row[] = [];
    const flushOk = () => {
      if (ok.length > 2) root.append(folded(ok));
      else ok.forEach((r) => root.append(callRow(r)));
      ok = [];
    };
    for (const r of run) {
      if (r.outcome?.ok) ok.push(r);
      else {
        flushOk();
        root.append(callRow(r));
      }
    }
    flushOk();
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
      const row: Row = { kind: 'call', id: e.id, tool: e.tool, about: e.about, outcome: outcomes.get(e.id) ?? null };
      const wait = pending.find((p) => p.id === e.id);
      if (run.length && run[0]?.tool !== e.tool) flushRun();
      run.push(row);
      if (wait) {
        flushRun();
        root.append(card(wait, ui, a, links));
        placed.add(wait.id);
      }
      continue;
    }
    flushRun();
    if (e.kind === 'prompt') root.append(h('div', { class: 'you', 'aria-label': 'You' }, h('p', {}, e.text)));
    else if (e.kind === 'tool') root.append(h('p', { class: 'call foreign' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('b', {}, e.name), e.about ? h('code', {}, e.about) : null, h('span', { class: 'note' }, 'not a Jura tool')));
    else if (e.kind === 'denied') root.append(h('p', { class: 'call refused' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('b', {}, e.name), h('span', { class: 'note' }, 'refused by Claude Code')));
    else if (e.kind === 'done' && e.outcome === 'failed') root.append(h('p', { class: 'failed', role: 'alert' }, `Claude Code failed: ${e.error ?? 'no reason given'}`));
    else if (e.kind === 'done' && e.outcome === 'stopped') root.append(h('p', { class: 'small muted' }, 'Stopped.'));
  }
  flushRun();
  flushText();
  // A waiting call whose row was not read yet.
  for (const p of pending) if (!placed.has(p.id)) root.append(card(p, ui, a, links));
  const s = shown(ui);
  if (ui.events.length === 0) root.append(empty(ui));
  if (s?.running) root.append(h('p', { class: 'working', role: 'status' }, h('span', { class: 'star', 'aria-hidden': 'true' }, '✻'), pending.length ? ' Waiting for you…' : ' Claude is working…'));
  return root;
}

function empty(ui: UiState): HTMLElement {
  const plan = modeOfShown(ui) === 'plan';
  return h(
    'div',
    { class: 'empty' },
    icon('mountain', { size: 28 }),
    h('p', {}, 'Ask Claude about your Jira, or ask it to do something there.'),
    h('p', { class: 'small muted' }, plan ? 'This conversation is in Plan: Claude reads and proposes, and changes nothing. Switch to Act below when you want changes.' : 'This conversation is in Act: changes follow what you set under Access.'),
  );
}

// ---------------------------------------------------------------- the composer (UX 4.2)

function switcher(ui: UiState, a: Actions): HTMLElement {
  const sessions = sessionsOf(ui.state);
  const pending = ui.state?.pending ?? [];
  const s = shown(ui);
  const name = s?.title || UNTITLED;
  const label = (x: SessionInfo) => `${x.title || UNTITLED}${pending.some((p) => p.session === x.id) ? ' · waiting for you' : x.running ? ' · working' : ''}`;
  return h(
    'label',
    { class: `chip switch${s?.running ? ' working' : ''}`, title: `${name}. Switch to another conversation.` },
    s?.running ? icon('wheel', { size: 12 }) : icon('agent', { size: 12 }),
    h('span', { class: 'switch-name' }, name),
    icon('down', { size: 12 }),
    h(
      'select',
      { 'aria-label': 'Conversation', 'data-fid': 'switch', onchange: (e: Event) => a.select((e.target as HTMLSelectElement).value) },
      ...sessions.map((x) => h('option', { value: x.id, selected: x.id === ui.selected }, label(x))),
      s ? null : h('option', { value: '', selected: true }, UNTITLED),
    ),
  );
}

function modeSwitch(ui: UiState, a: Actions): HTMLElement {
  const mode = modeOfShown(ui);
  const option = (m: ConversationMode, word: string, title: string) => h('button', { type: 'button', class: `seg${mode === m ? ' on' : ''}`, 'aria-pressed': String(mode === m), title, 'data-fid': `mode-${m}`, onclick: () => a.setMode(m) }, word);
  return h('div', { class: 'segs', role: 'group', 'aria-label': 'Plan or Act' }, option('plan', 'Plan', 'Plan: Claude reads and proposes; every change is refused'), option('act', 'Act', 'Act: changes follow what you set under Access'));
}

function chipsRow(ui: UiState, a: Actions): HTMLElement | null {
  const items: HTMLElement[] = [];
  const attached = (kind: 'issue' | 'board', words: string) => h('span', { class: 'chip attached' }, icon(kind, { size: 12 }), words, h('button', { type: 'button', class: 'chip-x', 'aria-label': `Remove ${words}`, onclick: () => a.detach(kind) }, icon('cross', { size: 10 })));
  const offerChip = (kind: 'issue' | 'board', words: string) => h('button', { type: 'button', class: 'chip offer', 'data-fid': `attach-${kind}`, title: `Tell Claude about the ${kind} of the open tab`, onclick: () => a.attach(kind) }, icon('plus', { size: 10 }), words);
  if (ui.chips.issue) items.push(attached('issue', ui.chips.issue));
  else if (ui.context.issue) items.push(offerChip('issue', `This issue ${ui.context.issue}`));
  if (ui.chips.board) items.push(attached('board', `Board ${ui.chips.board}`));
  else if (ui.context.board) items.push(offerChip('board', `This board ${ui.context.board}`));
  return items.length ? h('div', { class: 'chips' }, ...items) : null;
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
    prompts.length ? null : h('p', { class: 'small muted' }, 'No kept prompt matches. Keep one with … then "Keep this prompt".'),
    ...prompts.map((p, i) => h('button', { type: 'button', role: 'option', class: 'slash-item', 'data-fid': `slash-${i}`, onclick: () => a.usePrompt(p) }, h('b', {}, p.name), h('span', { class: 'small muted' }, p.text.slice(0, 90)))),
  );
}

function menuItems(ui: UiState, a: Actions) {
  const s = shown(ui);
  return [
    { label: UNTITLED, run: () => a.newConversation() },
    { label: 'Keep this prompt', run: () => a.sheet({ kind: 'keep' }) },
    ...(s ? [{ label: 'Close conversation', run: () => a.closeConversation(s.id) }] : []),
    'sep' as const,
    { label: 'Disconnect', run: () => a.disconnect(), danger: true },
  ];
}

export function composer(ui: UiState, a: Actions): HTMLElement {
  const s = ui.state;
  const policy = s?.policy;
  const running = shown(ui)?.running === true;
  const waiting = (s?.pending ?? []).some((p) => p.session === ui.selected);
  const menuOpen = ui.menu === AGENT_MENU;
  const off = !policy || !hasScope(policy);
  const field = h('textarea', {
    class: 'input',
    name: 'prompt',
    rows: 2,
    placeholder: off ? 'Choose a project under Access first.' : 'Ask about Jira…  ( / for kept prompts )',
    disabled: off,
    'aria-label': 'Prompt for Claude',
    'data-fid': 'prompt',
    value: ui.drafts[ui.selected ?? ''] ?? '',
    oninput: (e: Event) => a.draft((e.target as HTMLTextAreaElement).value),
    onkeydown: (e: Event) => {
      const key = e as KeyboardEvent;
      if (key.key !== 'Enter' || key.shiftKey || key.isComposing) return;
      key.preventDefault();
      a.send();
    },
  });
  return h(
    'div',
    { class: 'composer' },
    slashList(ui, a),
    field,
    chipsRow(ui, a),
    h(
      'div',
      { class: 'bar' },
      h(
        'div',
        { class: 'bar-start' },
        switcher(ui, a),
        policy ? h('button', { type: 'button', class: `scope${changesAllowed(policy) ? ' hot' : ''}`, 'data-fid': 'scope', title: 'What the agent may see and do. Click to change it under Access.', onclick: () => a.tab('access') }, icon('shield', { size: 12 }), changesAllowed(policy) ? `${scopeWords(policy).split(' · ')[0]} · changes allowed` : scopeWords(policy)) : null,
      ),
      h(
        'div',
        { class: 'bar-end' },
        modeSwitch(ui, a),
        h(
          'div',
          { class: 'menu-at' },
          iconButton('more', 'Conversation actions', { class: 'icon', 'aria-haspopup': 'menu', 'aria-expanded': String(menuOpen), 'data-fid': 'agent-more', 'data-menu-button': AGENT_MENU, onclick: () => a.menu(menuOpen ? null : AGENT_MENU) }),
          menuOpen ? menuView(AGENT_MENU, menuItems(ui, a), () => a.menu(null)) : null,
        ),
        running
          ? iconButton('stop', waiting ? 'Stop. The calls that wait are withdrawn.' : 'Stop', { class: 'send stop', 'data-fid': 'stop', onclick: () => a.stop() })
          : iconButton('send', 'Send. Enter sends, Shift with Enter is a new line.', { class: 'send', disabled: ui.busy || off, 'data-fid': 'send', onclick: () => a.send() }),
      ),
    ),
  );
}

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
  const notNow = h('button', { class: 'btn ghost', type: 'button', 'data-fid': 'suggest-not-now', title: 'Do not suggest this again. You can still add it under Access.', onclick: () => a.settings({ ...s.settings, quiet: [...s.settings.quiet, found.id] }) }, 'Not now');
  if (found.kind === 'project')
    return h(
      'section',
      { class: 'suggest', 'aria-label': `Suggestion: add project ${found.key}`, 'data-suggest': found.id },
      icon('issue', { size: 16 }),
      h('div', { class: 'suggest-words' }, h('p', {}, h('b', {}, found.issue), ' is open in your tab. Its project ', h('b', {}, found.name), ` (${found.key}) is not in scope, so Claude cannot read it.`)),
      h('div', { class: 'suggest-actions' }, h('button', { class: 'btn primary', type: 'button', 'data-fid': 'suggest-add', disabled: ui.busy, onclick: () => add(false) }, `Add ${found.key}`), notNow),
    );
  return h(
    'section',
    { class: 'suggest', 'aria-label': `Suggestion: add the board ${found.name}`, 'data-suggest': found.id },
    icon('board', { size: 16 }),
    h(
      'div',
      { class: 'suggest-words' },
      h('p', {}, 'The board ', h('b', {}, found.name), ' is open in your tab. Claude cannot use it yet.'),
      found.project ? h('p', { class: 'small muted' }, `Its project ${found.project.name} (${found.project.key}) is not in scope either: without it, Claude sees the board but none of its issues.`) : null,
    ),
    h(
      'div',
      { class: 'suggest-actions' },
      found.project ? h('button', { class: 'btn primary', type: 'button', 'data-fid': 'suggest-add-both', disabled: ui.busy, onclick: () => add(true) }, `Add board and ${found.project.key}`) : null,
      h('button', { class: found.project ? 'btn' : 'btn primary', type: 'button', 'data-fid': 'suggest-add', disabled: ui.busy, onclick: () => add(false) }, found.project ? 'Board only' : 'Add board'),
      notNow,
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
