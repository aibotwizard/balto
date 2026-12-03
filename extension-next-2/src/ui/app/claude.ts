// The Claude tab (docs/extension-next/claude-tab.md, UC-37): prompts for Claude Code in the member's
// workspace, and its answers. Only in Chrome: in VS Code, Claude Code is beside Balto. The tab
// shows what the service worker answers; it holds neither the address nor the code.
// Drawn as Claude Code draws its own panel: the conversation, then one box with the prompt and a
// bar under it. In the bar: the switcher, with the conversations VS Code keeps (UC-37 A8) and the
// Claude Code sessions open elsewhere (UC-37 A11); the project of the one that is shown; a small
// menu; and Send or Stop.
import { SESSIONS_MAX, type BridgeEvent, type Events, type OpenSession, type Project, type SessionInfo, type Transcript, type Where } from '../../claude/protocol';
import type { ClaudeError, Link } from '../../engine/claude';
import type { Snapshot } from '../../engine/service';
import { append, h, iconButton } from '../dom';
import { icon } from '../icons';
import { menuView, type MenuItem } from '../menu';
import type { AppActions, UiState } from './types';

export type ClaudeUi = {
  /** The connection, with the conversations VS Code keeps and the sessions open elsewhere; null until the service worker was asked. */
  link: Link | null;
  /** The id of the conversation or the session open elsewhere that is shown, or null when there is none. Kept only while the view is open. */
  selected: string | null;
  /** What is shown, as far as it was read. Kept only while the view is open. */
  events: BridgeEvent[];
  next: number;
  /** The prompt being typed. */
  draft: string;
  busy: boolean;
  error: ClaudeError | null;
};

export const EMPTY_CLAUDE: ClaudeUi = { link: null, selected: null, events: [], next: 0, draft: '', busy: false, error: null };

/** The id of the tab's small menu, in `ui.menu`. */
export const CLAUDE_MENU = 'claude-menu';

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

/** The Claude Code sessions open elsewhere, as VS Code last listed them, in its order (UC-37 A11). */
export const openOf = (c: ClaudeUi): OpenSession[] => (c.link?.state === 'connected' ? c.link.open : []);

/** The conversation that is shown, as the list names it. Null when what is shown is a session open elsewhere. */
export const shownSession = (c: ClaudeUi): SessionInfo | null => sessionsOf(c).find((s) => s.id === c.selected) ?? null;

/** The session open elsewhere that is shown (UC-37 A11), or null. */
export const shownOpen = (c: ClaudeUi): OpenSession | null => openOf(c).find((s) => s.id === c.selected) ?? null;

/** Another conversation, or a session open elsewhere, is shown from its start (UC-37 A8, A11). */
export function selectSession(c: ClaudeUi, id: string | null): ClaudeUi {
  return id === c.selected ? c : { ...c, selected: id, events: [], next: 0, error: null };
}

/**
 * The lists as VS Code gives them now (UC-37 A8, A11). When what is shown is in neither, closed
 * from here or elsewhere, or gone with VS Code's window, the first conversation is shown.
 * `open` left out: the sessions open elsewhere are kept as they were.
 */
export function applySessions(c: ClaudeUi, sessions: SessionInfo[], open?: OpenSession[]): ClaudeUi {
  if (c.link?.state !== 'connected') return c;
  const held = { ...c, link: { ...c.link, sessions, open: open ?? c.link.open } };
  const there = sessions.some((s) => s.id === c.selected) || held.link.open.some((s) => s.id === c.selected);
  return there ? held : { ...held, selected: sessions[0]?.id ?? null, events: [], next: 0 };
}

/**
 * What was read of the conversation `session` is added to what the tab holds (UC-37 A1), and the
 * lists that came with it are taken. Events of a conversation that is no longer shown are left out.
 * A conversation whose numbers start over is not the one the tab holds: the tab starts over.
 */
export function applyEvents(c: ClaudeUi, session: string, e: Events): ClaudeUi {
  const listed = applySessions(c, e.sessions, e.open);
  if (session !== c.selected || listed.selected !== session) return listed;
  if (e.next < c.next) return { ...listed, events: [], next: 0 };
  // What VS Code no longer keeps is not shown here either.
  const held = c.events.filter((event) => event.n >= e.first);
  const last = held[held.length - 1]?.n ?? -1;
  return { ...listed, events: [...held, ...e.events.filter((event) => event.n > last)], next: e.next };
}

/** UC-37 A11: what a session open elsewhere said lately takes the place of what was shown of it. */
export function applyTranscript(c: ClaudeUi, session: string, t: Transcript): ClaudeUi {
  const listed = applySessions(c, t.sessions, t.open);
  if (session !== c.selected || listed.selected !== session) return listed;
  return { ...listed, events: t.events, next: t.events.length };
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

/** Claude is working: the star and the words, as Claude Code says it. Never colour alone. */
const working = (): HTMLElement => h('p', { class: 'cl-working', role: 'status' }, h('span', { class: 'cl-star', 'aria-hidden': 'true' }, '✻'), ' Claude is working…');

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
    if (event.kind === 'prompt') append(root, h('div', { class: 'cl-prompt', 'aria-label': 'You' }, h('p', {}, event.text)));
    else if (event.kind === 'tool') append(root, h('p', { class: 'cl-tool' }, h('b', {}, event.name), event.about ? h('code', {}, event.about) : null));
    else if (event.kind === 'denied') {
      denied = true;
      append(root, h('p', { class: 'cl-denied small' }, `Not allowed: ${[event.name, event.about].filter(Boolean).join(' ')}`));
    } else if (event.outcome === 'failed') append(root, h('p', { class: 'cl-failed error' }, `Claude Code failed: ${event.error ?? 'no reason given'}`));
    else if (event.outcome === 'stopped') append(root, h('p', { class: 'cl-stopped small muted' }, 'Stopped.'));
  }
  flush();
  if (denied) append(root, h('p', { class: 'cl-hint small muted' }, 'What Claude Code may do without asking is set in Claude Code\'s own settings in the workspace. Balto changes none of it.'));
  const open = shownOpen(c);
  if (c.events.length === 0) append(root, h('p', { class: 'cl-empty muted' }, open ? 'Nothing to show of this session yet.' : 'Nothing yet. Ask Claude Code about the workspace, or ask it to do something there.'));
  if (shownSession(c)?.running || open?.running) append(root, working());
  return root;
}

const UNTITLED = 'New conversation';
const WHERE: Record<Where, string> = { vscode: 'VS Code', terminal: 'Terminal', other: 'Claude Code' };
const projectWords = (p: Project): string => (p.branch ? `${p.name} ⎇ ${p.branch}` : p.name);
const workingWord = (running: boolean): string => (running ? ' · working' : '');

/**
 * The switcher (UC-37 A8, A11): one choice in the bar, as Claude Code's own. First the
 * conversations of the tab, in VS Code's order; then the sessions open elsewhere, under their
 * project. A choice that is working says so in words.
 */
function switcher(c: ClaudeUi, a: AppActions): HTMLElement {
  const sessions = sessionsOf(c);
  const open = openOf(c);
  const shown = shownSession(c) ?? shownOpen(c);
  const option = (id: string, label: string) => h('option', { value: id, selected: id === c.selected }, label);
  const groups: HTMLElement[] = [];
  if (sessions.length > 0 || !shown) {
    groups.push(
      h(
        'optgroup',
        { label: 'In Balto' },
        ...sessions.map((s) => option(s.id, `${s.title || UNTITLED}${workingWord(s.running)}`)),
        // With nothing shown, the prompt starts a conversation: the switcher says so.
        shown ? null : option('', UNTITLED),
      ),
    );
  }
  const byProject = new Map<string, OpenSession[]>();
  for (const s of open) {
    const key = s.project ? projectWords(s.project) : 'Other folders';
    byProject.set(key, [...(byProject.get(key) ?? []), s]);
  }
  for (const [label, list] of byProject) groups.push(h('optgroup', { label }, ...list.map((s) => option(s.id, `${s.title || UNTITLED} · ${WHERE[s.where]}${workingWord(s.running)}`))));
  const name = shown?.title || UNTITLED;
  const running = shown?.running === true;
  return h(
    'label',
    { class: `cc-chip cc-switch${running ? ' working' : ''}`, title: `${name}${running ? ': Claude is working' : ''}. Switch to another conversation or session.` },
    running ? icon('wheel', { size: 12 }) : icon('chat', { size: 12 }),
    h('span', { class: 'cc-switch-name' }, name),
    icon('down', { size: 12 }),
    h(
      'select',
      {
        'aria-label': 'Conversation',
        'data-fid': 'claude-switch',
        onchange: (e: Event) => {
          const id = (e.target as HTMLSelectElement).value;
          if (id) a.claudeSelect(id);
        },
      },
      ...groups,
    ),
  );
}

/** The project of what is shown (UC-37 A11): the git repository and its branch. */
function projectChip(c: ClaudeUi): HTMLElement | null {
  const link = c.link;
  if (link?.state !== 'connected') return null;
  const project = shownOpen(c)?.project ?? shownSession(c)?.project ?? link.project;
  const name = project?.name ?? link.workspace;
  if (!name) return null;
  return h(
    'span',
    { class: 'cc-project', 'data-fid': 'claude-project', title: project?.branch ? `Git repository ${name}, branch ${project.branch}` : `Folder ${name}` },
    icon('folder', { size: 12 }),
    h('span', { class: 'cc-project-name' }, name),
    project?.branch ? h('span', { class: 'cc-branch' }, icon('branch', { size: 12 }), project.branch) : null,
  );
}

/** The small menu: what is done less often than writing a prompt. */
function menuItems(c: ClaudeUi, a: AppActions): MenuItem[] {
  const shown = shownSession(c);
  const items: MenuItem[] = [{ label: UNTITLED, run: () => a.claudeNew() }];
  // Before the first prompt, Claude Code has no conversation to show.
  if (shown && shown.next > 0) items.push({ label: 'Open in VS Code', run: () => a.claudeOpen() });
  if (shown) items.push({ label: 'Close conversation', run: () => a.claudeClose(shown.id) });
  if (c.link?.state === 'connected') items.push('sep', { label: 'Disconnect', run: () => a.claudeDisconnect() });
  return items;
}

/** The bar under the prompt, as Claude Code's own: the switcher and the project at the start, the menu and Send or Stop at the end. */
function bar(c: ClaudeUi, ui: UiState, a: AppActions): HTMLElement {
  const running = shownSession(c)?.running === true;
  const menuOpen = ui.menu === CLAUDE_MENU;
  const link = c.link;
  return h(
    'div',
    { id: 'claude-bar', class: 'cc-bar' },
    h('div', { class: 'cc-bar-start' }, switcher(c, a), projectChip(c)),
    h(
      'div',
      { class: 'cc-bar-end' },
      h(
        'div',
        { class: 'cc-menu-at' },
        iconButton('more', 'Conversation actions', { class: 'icon cc-icon', 'aria-haspopup': 'menu', 'aria-expanded': String(menuOpen), 'data-fid': 'claude-more', 'data-menu-button': CLAUDE_MENU, title: link?.state === 'connected' ? `Conversation actions. Connected to ${link.address}` : 'Conversation actions', onclick: () => a.menu(menuOpen ? null : CLAUDE_MENU) }),
        menuOpen ? menuView(CLAUDE_MENU, menuItems(c, a), { open: () => undefined, close: () => a.menu(null) }) : null,
      ),
      running
        ? iconButton('stop', 'Stop', { class: 'cc-send stop', 'data-fid': 'claude-stop', title: 'Stop. Claude goes on when this panel is closed, until you stop it.', onclick: () => a.claudeStop() })
        : iconButton('send', 'Send', { class: 'cc-send', disabled: c.busy, 'data-fid': 'claude-send', title: 'Send. Enter sends, Shift with Enter is a new line.', onclick: () => a.claudeSend() }),
    ),
  );
}

/** UC-37 A11: a session open elsewhere is read here; what is sent continues it in Balto, as a copy. */
function notice(c: ClaudeUi): HTMLElement | null {
  const open = shownOpen(c);
  if (!open) return null;
  return h('p', { id: 'claude-notice', class: 'cc-notice' }, h('b', {}, `Open in ${WHERE[open.where]}`), ' · what you send continues it here as a copy; the session there is left as it is.');
}

/** The parts that change while Claude writes. The field with the prompt being typed is not among them. */
export function claudeParts(_s: Snapshot, ui: UiState, a: AppActions): { log: HTMLElement; bar: HTMLElement; notice: HTMLElement } {
  return { log: log(ui.claude), bar: bar(ui.claude, ui, a), notice: notice(ui.claude) ?? h('p', { id: 'claude-notice', hidden: true }) };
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
  const error = c.error ? h('p', { class: 'error', role: 'alert' }, WORDS[c.error]) : null;
  if (!link) return h('div', { class: 'stack claude' }, h('h2', {}, 'Claude'), h('div', { class: 'skeleton' }));
  if (link.state === 'none') return append(h('div', { class: 'stack claude' }, h('h2', {}, 'Claude')), connectPanel(c, a), error);
  if (link.state === 'lost') {
    const said = link.reason === 'unreachable' ? WORDS.unreachable.replace('VS Code does not answer.', `VS Code does not answer at ${link.address}.`) : WORDS[link.reason];
    return append(
      h('div', { class: 'stack claude' }, h('h2', {}, 'Claude')),
      h('p', { class: 'banner late', role: 'alert' }, said),
      h('div', { class: 'btnrow' }, h('button', { class: 'btn primary', style: 'flex:none', disabled: c.busy, 'data-fid': 'claude-retry', onclick: () => a.claudeRetry() }, 'Try again'), h('button', { class: 'btn', style: 'flex:none', 'data-fid': 'claude-disconnect', onclick: () => a.claudeDisconnect() }, 'Connect with a new code')),
    );
  }
  // Connected: no title above the conversation. What it is, and where, is said in the bar.
  const parts = claudeParts(s, ui, a);
  const open = shownOpen(c);
  const field = h(
    'textarea',
    {
      class: 'cc-input',
      name: 'prompt',
      rows: 2,
      placeholder: open ? 'Continue this session here…' : 'Ask Claude Code…',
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
  return append(h('div', { class: 'stack claude connected' }), parts.log, h('div', { class: 'cc-composer' }, parts.notice, field, parts.bar), error);
}
