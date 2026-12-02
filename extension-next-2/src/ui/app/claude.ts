// The Claude tab (docs/extension-next/claude-tab.md, UC-37): prompts for Claude Code in the member's
// workspace, and its answers. Only in Chrome: in VS Code, Claude Code is beside Balto. The tab
// shows what the service worker answers; it holds neither the address nor the code.
// Several conversations are kept in VS Code (UC-37 A8): the tab lists them as VS Code does, in
// its order and with its word on where Claude is working, and shows one of them.
import { SESSIONS_MAX, type BridgeEvent, type Events, type SessionInfo } from '../../claude/protocol';
import type { ClaudeError, Link } from '../../engine/claude';
import type { Snapshot } from '../../engine/service';
import { append, h, iconButton, pill } from '../dom';
import type { AppActions, UiState } from './types';

export type ClaudeUi = {
  /** The connection, with the conversations VS Code keeps; null until the service worker was asked. */
  link: Link | null;
  /** The id of the conversation that is shown, or null when there is none. Kept only while the view is open. */
  selected: string | null;
  /** The conversation that is shown, as far as it was read. Kept only while the view is open. */
  events: BridgeEvent[];
  next: number;
  /** The prompt being typed. */
  draft: string;
  busy: boolean;
  error: ClaudeError | null;
};

export const EMPTY_CLAUDE: ClaudeUi = { link: null, selected: null, events: [], next: 0, draft: '', busy: false, error: null };

const WORDS: Record<ClaudeError, string> = {
  unreachable: 'VS Code does not answer. Is the workspace open in VS Code, and is Claude Code still shared there? If VS Code gave the port another number, connect with a new code.',
  code_invalid: 'VS Code refuses the code. A newer code replaced it, or the sharing was stopped there. Connect with a new code.',
  not_bridge: 'Something else answers at this address, not Balto in VS Code.',
  not_from_balto: 'VS Code refused the request.',
  busy: 'Claude is still working on the last prompt.',
  too_long: 'The prompt is too long.',
  empty: 'Write a prompt first.',
  not_found: 'Balto in VS Code is older than this Balto and cannot do this yet.',
  no_conversation: 'This conversation is not there any more, or nothing was asked in it yet.',
  no_claude_panel: 'The Claude Code extension is not installed in that VS Code window.',
  too_many: `There are ${SESSIONS_MAX} conversations already. Close one to start another.`,
  bridge_old: 'Balto in VS Code is older than this Balto and has to be updated. Update Balto in that VS Code window, then try again.',
  not_connected: 'Not connected to VS Code.',
  not_a_code: 'This is not a connection code. Copy it again in VS Code: it starts with http://127.0.0.1.',
  not_allowed: 'Chrome was not allowed to reach this computer\'s own address, so Balto cannot reach VS Code.',
  off: 'The Claude tab is turned off. Turn it on in Settings.',
};

export const claudeWords = (error: ClaudeError): string => WORDS[error];

/** The conversations as VS Code last listed them, in its order. */
export const sessionsOf = (c: ClaudeUi): SessionInfo[] => (c.link?.state === 'connected' ? c.link.sessions : []);

/** The conversation that is shown, as the list names it. */
export const shownSession = (c: ClaudeUi): SessionInfo | null => sessionsOf(c).find((s) => s.id === c.selected) ?? null;

/** Another conversation is shown, from its start (UC-37 A8). */
export function selectSession(c: ClaudeUi, id: string | null): ClaudeUi {
  return id === c.selected ? c : { ...c, selected: id, events: [], next: 0, error: null };
}

/**
 * The list as VS Code gives it now (UC-37 A8). When the conversation that is shown is not in it,
 * closed from here or elsewhere, or gone with VS Code's window, the first of the list is shown.
 */
export function applySessions(c: ClaudeUi, sessions: SessionInfo[]): ClaudeUi {
  if (c.link?.state !== 'connected') return c;
  const held = { ...c, link: { ...c.link, sessions } };
  return sessions.some((s) => s.id === c.selected) ? held : { ...held, selected: sessions[0]?.id ?? null, events: [], next: 0 };
}

/**
 * What was read of the conversation `session` is added to what the tab holds (UC-37 A1), and the
 * list that came with it is taken. Events of a conversation that is no longer shown are left out.
 * A conversation whose numbers start over is not the one the tab holds: the tab starts over.
 */
export function applyEvents(c: ClaudeUi, session: string, e: Events): ClaudeUi {
  const listed = applySessions(c, e.sessions);
  if (session !== c.selected || listed.selected !== session) return listed;
  if (e.next < c.next) return { ...listed, events: [], next: 0 };
  // What VS Code no longer keeps is not shown here either.
  const held = c.events.filter((event) => event.n >= e.first);
  const last = held[held.length - 1]?.n ?? -1;
  return { ...listed, events: [...held, ...e.events.filter((event) => event.n > last)], next: e.next };
}

/** Claude's words: text as it was written, and what is between fences as code. Never markup. */
function words(text: string): HTMLElement {
  const block = h('div', { class: 'cl-text' });
  text.split('```').forEach((part, i) => {
    if (i % 2 === 1) append(block, h('pre', {}, part.replace(/^[^\n]*\n/, '')));
    else if (part.trim()) append(block, h('p', {}, part.trim()));
  });
  return block;
}

function log(c: ClaudeUi): HTMLElement {
  const root = h('div', { id: 'claude-log', class: 'claude-log', role: 'log', 'aria-label': 'The conversation with Claude Code' });
  let text = '';
  const flush = () => {
    if (text) append(root, words(text));
    text = '';
  };
  let denied = false;
  for (const event of c.events) {
    if (event.kind === 'text') {
      text += event.text;
      continue;
    }
    flush();
    if (event.kind === 'prompt') append(root, h('div', { class: 'cl-prompt' }, h('b', {}, 'You'), h('p', {}, event.text)));
    else if (event.kind === 'tool') append(root, h('p', { class: 'cl-tool small muted' }, [event.name, event.about].filter(Boolean).join(' ')));
    else if (event.kind === 'denied') {
      denied = true;
      append(root, h('p', { class: 'cl-denied small' }, `Not allowed: ${[event.name, event.about].filter(Boolean).join(' ')}`));
    } else if (event.outcome === 'failed') append(root, h('p', { class: 'cl-failed error' }, `Claude Code failed: ${event.error ?? 'no reason given'}`));
    else if (event.outcome === 'stopped') append(root, h('p', { class: 'cl-stopped small muted' }, 'Stopped.'));
  }
  flush();
  if (denied) append(root, h('p', { class: 'cl-hint small muted' }, 'What Claude Code may do without asking is set in Claude Code\'s own settings in the workspace. Balto changes none of it.'));
  if (c.events.length === 0) append(root, h('p', { class: 'cl-empty muted' }, 'Nothing yet. Ask Claude Code about the workspace, or ask it to do something there.'));
  if (shownSession(c)?.running) append(root, h('p', { class: 'cl-working small', role: 'status' }, 'Claude is working…'));
  return root;
}

const UNTITLED = 'New conversation';

/** Claude is working in a conversation: the wheel and the word, never colour alone. */
function workingMark(): HTMLElement {
  const mark = pill('primary', 'wheel', 'Working', 'Claude is working in this conversation');
  mark.classList.add('cl-mark');
  return mark;
}

/**
 * The conversations, as tabs one above the other (UC-37 A8): each with its title, and with the
 * wheel and the word "Working" where Claude is working now. The arrow keys, Home and End go
 * through them, and Delete closes one (UC-37 A9). Nothing is listed when there is none.
 */
function sessionList(c: ClaudeUi, a: AppActions): HTMLElement | null {
  const sessions = sessionsOf(c);
  if (sessions.length === 0) return null;
  const last = sessions.length - 1;
  // One stop for the Tab key: the one that is shown, or the first when none is.
  const stop = sessions.some((s) => s.id === c.selected) ? c.selected : sessions[0]?.id;
  const onKey = (at: number, id: string) => (e: Event) => {
    const key = (e as KeyboardEvent).key;
    const to = key === 'ArrowDown' || key === 'ArrowRight' ? (at === last ? 0 : at + 1) : key === 'ArrowUp' || key === 'ArrowLeft' ? (at === 0 ? last : at - 1) : key === 'Home' ? 0 : key === 'End' ? last : -1;
    if (to < 0 && key !== 'Delete') return;
    e.preventDefault();
    if (key === 'Delete') a.claudeClose(id);
    else a.claudeSelect(sessions[to]?.id ?? id);
  };
  return h(
    'div',
    { class: 'cl-sessions', role: 'tablist', 'aria-label': 'Conversations with Claude Code', 'aria-orientation': 'vertical' },
    ...sessions.map((s, at) => {
      const name = s.title || UNTITLED;
      const shown = s.id === c.selected;
      return h(
        'div',
        { class: `cl-session${shown ? ' on' : ''}`, role: 'presentation' },
        h(
          'button',
          { type: 'button', class: 'cl-tab', role: 'tab', 'aria-selected': String(shown), 'aria-controls': 'claude-log', tabindex: s.id === stop ? 0 : -1, title: name, 'data-fid': `claude-session-${s.id}`, 'data-session': s.id, onclick: () => a.claudeSelect(s.id), onkeydown: onKey(at, s.id) },
          h('span', { class: 'cl-title' }, name),
          s.running ? workingMark() : null,
        ),
        iconButton('cross', `Close conversation: ${name}`, { class: 'icon cl-close', 'data-fid': `claude-close-${s.id}`, onclick: () => a.claudeClose(s.id) }),
      );
    }),
  );
}

function head(c: ClaudeUi, a: AppActions): HTMLElement {
  const link = c.link;
  const root = h('div', { id: 'claude-head', class: 'claude-head' });
  if (link?.state !== 'connected') return root;
  const shown = shownSession(c);
  return append(
    root,
    h('p', {}, h('b', {}, `Claude Code in ${link.workspace || 'your workspace'}`), ' ', h('span', { class: 'tag' }, 'Connected')),
    h(
      'div',
      { class: 'btnrow claude-tools' },
      h('button', { class: 'link', 'data-fid': 'claude-new', title: 'Starts another conversation. The ones in the list are kept, and Claude goes on working in them.', onclick: () => a.claudeNew() }, UNTITLED),
      // Before the first prompt, Claude Code has no conversation to show.
      h('button', { class: 'link', disabled: !shown || shown.next === 0, 'data-fid': 'claude-open', title: 'Shows this conversation in the Claude Code extension of that VS Code window', onclick: () => a.claudeOpen() }, 'Open in VS Code'),
      h('button', { class: 'link', 'data-fid': 'claude-disconnect', title: `Forgets ${link.address} and the code in this browser`, onclick: () => a.claudeDisconnect() }, 'Disconnect'),
    ),
    sessionList(c, a),
  );
}

function actionsRow(c: ClaudeUi, a: AppActions): HTMLElement {
  const running = shownSession(c)?.running === true;
  return h(
    'div',
    { id: 'claude-actions', class: 'btnrow' },
    running ? h('button', { class: 'btn', style: 'flex:none', 'data-fid': 'claude-stop', onclick: () => a.claudeStop() }, 'Stop') : h('button', { class: 'btn primary', style: 'flex:none', disabled: c.busy, 'data-fid': 'claude-send', onclick: () => a.claudeSend() }, 'Send'),
    h('span', { class: 'small muted' }, running ? 'Claude goes on when this panel is closed.' : 'Enter sends, Shift with Enter is a new line.'),
  );
}

/** The parts that change while Claude writes, the list of the conversations in the first of them. The field with the prompt being typed is not among them. */
export function claudeParts(_s: Snapshot, ui: UiState, a: AppActions): { head: HTMLElement; log: HTMLElement; actions: HTMLElement } {
  return { head: head(ui.claude, a), log: log(ui.claude), actions: actionsRow(ui.claude, a) };
}

function connectPanel(c: ClaudeUi, a: AppActions): HTMLElement {
  const connect = (from: HTMLElement) => {
    const code = (from.closest('.btnrow')?.querySelector('input') as HTMLInputElement | null)?.value.trim() ?? '';
    if (code) a.claudeConnect(code);
  };
  return h(
    'div',
    { class: 'panel', 'aria-label': 'Connect to VS Code' },
    h('h3', {}, 'Connect to VS Code'),
    h('p', {}, 'Send prompts to Claude Code in your workspace, for example in a dev container, and read its answers here. Claude Code runs there, with its own settings and its own sign-in.'),
    h('ol', { class: 'steps' }, h('li', {}, 'In VS Code, in the window of the workspace, run the command ', h('b', {}, 'Balto: Connect Chrome to Claude Code'), '. It copies a connection code.'), h('li', {}, 'Paste the code here.')),
    h(
      'div',
      { class: 'btnrow', style: 'margin-top:8px' },
      h('input', { class: 'field', type: 'password', name: 'code', placeholder: 'http://127.0.0.1:…', autocomplete: 'off', 'aria-label': 'Connection code', 'data-fid': 'claude-code', onkeydown: (e: Event) => ((e as KeyboardEvent).key === 'Enter' ? connect(e.target as HTMLElement) : undefined) }),
      h('button', { class: 'btn primary', style: 'flex:none', disabled: c.busy, 'data-fid': 'claude-connect', onclick: (e: Event) => connect(e.target as HTMLElement) }, 'Connect'),
    ),
    h('p', { class: 'small muted', style: 'margin-top:8px' }, 'Chrome asks once to allow 127.0.0.1: that is this computer. The code is kept in this browser; nothing of a conversation is.'),
  );
}

export function claudeScreen(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const c = ui.claude;
  const link = c.link;
  const root = h('div', { class: 'stack claude' }, h('h2', {}, 'Claude'));
  const error = c.error ? h('p', { class: 'error', role: 'alert' }, WORDS[c.error]) : null;
  if (!link) return append(root, h('div', { class: 'skeleton' }));
  if (link.state === 'none') return append(root, connectPanel(c, a), error);
  if (link.state === 'lost') {
    const said = link.reason === 'unreachable' ? WORDS.unreachable.replace('VS Code does not answer.', `VS Code does not answer at ${link.address}.`) : WORDS[link.reason];
    return append(
      root,
      h('p', { class: 'banner late', role: 'alert' }, said),
      h('div', { class: 'btnrow' }, h('button', { class: 'btn primary', style: 'flex:none', disabled: c.busy, 'data-fid': 'claude-retry', onclick: () => a.claudeRetry() }, 'Try again'), h('button', { class: 'btn', style: 'flex:none', 'data-fid': 'claude-disconnect', onclick: () => a.claudeDisconnect() }, 'Connect with a new code')),
    );
  }
  const parts = claudeParts(s, ui, a);
  const field = h(
    'textarea',
    {
      class: 'field claude-prompt',
      name: 'prompt',
      rows: 3,
      placeholder: 'Ask Claude Code…',
      'aria-label': 'Prompt for Claude Code',
      'data-fid': 'claude-prompt',
      oninput: (e: Event) => a.claudeDraft((e.target as HTMLTextAreaElement).value),
      onkeydown: (e: Event) => {
        const key = e as KeyboardEvent;
        if (key.key !== 'Enter' || key.shiftKey || key.isComposing) return;
        key.preventDefault();
        a.claudeSend();
      },
    },
    c.draft,
  );
  return append(root, parts.head, parts.log, h('div', { class: 'claude-composer' }, field, parts.actions), error);
}
