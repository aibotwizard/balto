// @vitest-environment jsdom
// The Claude tab (docs/extension-next/claude-tab.md, UC-37): connecting, the conversation, and what
// is said when VS Code does not answer. The screens show what the service worker answers.
import { describe, expect, it, vi } from 'vitest';
import { harness, setUp } from '../../../test/harness';
import { scenario } from '../../../test/scenario';
import type { BridgeEvent, SessionInfo } from '../../claude/protocol';
import type { Link } from '../../engine/claude';
import type { Snapshot } from '../../engine/service';
import { mount } from '../dom';
import { EMPTY_AGREEMENT_FORM } from './agreement';
import { applyEvents, applySessions, claudeParts, claudeWords, EMPTY_CLAUDE, selectSession, type ClaudeUi } from './claude';
import { renderApp, type AppActions, type UiState } from './screens';

const uiOf = (claude: Partial<ClaudeUi> = {}, over: Partial<UiState> = {}): UiState => ({ view: 'panel', route: 'claude', tab: 'waiting', stage: null, later: [], more: [], openTickets: [], openKey: null, menu: null, sheet: null, sheetKey: null, showSnoozed: false, showDismissed: false, filter: '', undo: null, keysHelp: false, inboxOnlyMine: false, inboxEarlier: null, busy: null, error: null, toast: null, onTabKey: null, space: { groups: null, groupId: null, projects: null, chosen: [], name: '', created: null }, trackForm: { groups: null, groupId: null, projects: null, chosen: null }, agreement: EMPTY_AGREEMENT_FORM, note: null, claude: { ...EMPTY_CLAUDE, ...claude }, ...over });
const actionsOf = (): AppActions => new Proxy({}, { get: (target: Record<string, unknown>, name: string) => (name === 'inSidePanel' ? undefined : (target[name] ??= vi.fn())) }) as unknown as AppActions;

/** The member turned the Claude tab on in Settings (UC-37 A10), unless `on` is false: then it is as after installing. */
async function snapshotOf(host: 'chrome' | 'vscode' = 'chrome', on = true): Promise<Snapshot> {
  const h = harness(scenario('2026-11-23T08:00:00.000Z'));
  await setUp(h);
  const { snapshot } = on ? await h.send({ type: 'settings', claudeTab: true }) : await h.send({ type: 'snapshot' });
  return { ...snapshot, host };
}

function render(s: Snapshot, ui: UiState) {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const a = actionsOf();
  renderApp(root, s, ui, a);
  // A conversation in the list is a tab, not a button: one that has no title yet is named "New conversation", as the button is.
  const button = (name: string) => Array.from(root.querySelectorAll<HTMLButtonElement>('button:not([role="tab"])')).find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name);
  const tabs = () => Array.from(root.querySelectorAll<HTMLButtonElement>('[role="tablist"] [role="tab"]'));
  return { root, a, button, tabs, text: () => root.textContent ?? '' };
}

/** A conversation as the bridge lists it. */
const listed = (id: string, title = '', running = false, next = 0): SessionInfo => ({ id, title, running, next, startedAt: '2026-12-01T09:00:00.000Z', lastAt: '2026-12-01T09:00:00.000Z' });
/** Something was asked in it: its next event is not the first. */
const ONE = listed('one', 'What does build.mjs do?', false, 2);
/** Connected, with these conversations. */
const linked = (...sessions: SessionInfo[]): Link => ({ state: 'connected', address: '127.0.0.1:47616', workspace: 'payments-api', sessions });
/** Connected, with one conversation, which is shown. */
const CONNECTED: Link = linked(ONE);
const SHOWN = { link: CONNECTED, selected: 'one' };
/** The same, while Claude is working in it. */
const WORKING = { link: linked({ ...ONE, running: true }), selected: 'one' };
const numbered = (bodies: Record<string, unknown>[]): BridgeEvent[] => bodies.map((body, n) => ({ n, ...body }) as BridgeEvent);

describe('The Claude tab (UC-37)', () => {
  it('UC-37: Chrome has a Claude tab in the side panel and in the full view; VS Code, which has Claude Code itself, has none', async () => {
    const chrome = await snapshotOf();
    expect(render(chrome, uiOf({}, { route: 'home' })).root.querySelector('[data-fid="nav-claude"]')?.textContent).toBe('Claude');
    expect(render(chrome, uiOf({}, { route: 'home', view: 'full' })).root.querySelector('[data-fid="nav-claude"]')?.textContent).toBe('Claude');
    const vscode = await snapshotOf('vscode');
    expect(render(vscode, uiOf({}, { route: 'home' })).root.querySelector('[data-fid="nav-claude"]')).toBeNull();
    expect(render(vscode, uiOf()).text()).not.toContain('Claude');
  });

  it('UC-37 A10: the Claude tab is shown only when it is turned on in Settings, and it is off until then', async () => {
    const item = (s: Snapshot, view: UiState['view']) => render(s, uiOf({}, { route: 'home', view })).root.querySelector('[data-fid="nav-claude"]');
    // As installed: no item in the side panel's bar nor in the full view's sidebar, and the route shows Home.
    const off = await snapshotOf('chrome', false);
    expect(off.claudeTab).toBe(false);
    expect([item(off, 'panel'), item(off, 'full')]).toEqual([null, null]);
    const there = render(off, uiOf({ link: { state: 'none' } }));
    expect(there.root.querySelector('.claude')).toBeNull();
    expect(there.text()).toContain('Nothing is your move.');
    expect(there.text()).not.toContain('Connect to VS Code');
    // Settings offers it, with what it is for.
    const settings = render(off, uiOf({}, { route: 'settings' }));
    const panel = settings.root.querySelector('[aria-label="Claude Code"]') as HTMLElement;
    expect(panel.querySelector('h3')?.textContent).toBe('Claude Code');
    const box = panel.querySelector('input[name="claudeTab"]') as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.closest('label')?.textContent).toBe('Show the Claude tab');
    expect(panel.querySelector('p')?.textContent).toBe('The Claude tab sends prompts to Claude Code in your workspace in VS Code and shows its answers. While it is off, Balto asks nothing of this computer, and the connection to VS Code is forgotten.');
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(settings.a.act).toHaveBeenCalledWith({ type: 'settings', claudeTab: true }, 'Saved in this browser');
    // Turned on: the item is in both, the route shows the tab, and Settings says that it is on.
    const on = await snapshotOf();
    expect(on.claudeTab).toBe(true);
    expect([item(on, 'panel')?.textContent, item(on, 'full')?.textContent]).toEqual(['Claude', 'Claude']);
    expect(render(on, uiOf({ link: { state: 'none' } })).text()).toContain('Connect to VS Code');
    const again = render(on, uiOf({}, { route: 'settings' }));
    const shown = again.root.querySelector('input[name="claudeTab"]') as HTMLInputElement;
    expect(shown.checked).toBe(true);
    shown.checked = false;
    shown.dispatchEvent(new Event('change', { bubbles: true }));
    expect(again.a.act).toHaveBeenCalledWith({ type: 'settings', claudeTab: false }, 'Saved in this browser');
    // VS Code has Claude Code itself: no tab and no switch, whatever is stored.
    const vscode = await snapshotOf('vscode');
    expect(render(vscode, uiOf({}, { route: 'settings' })).root.querySelector('[aria-label="Claude Code"]')).toBeNull();
    expect(item(vscode, 'panel')).toBeNull();
  });

  it('UC-37 steps 1 and 2: not connected, the tab says how to get a code, and Connect passes on what was pasted', async () => {
    const { root, a, button, text } = render(await snapshotOf(), uiOf({ link: { state: 'none' } }));
    expect(text()).toContain('Balto: Connect Chrome to Claude Code');
    expect(text()).toContain('127.0.0.1');
    const field = root.querySelector<HTMLInputElement>('input[name="code"]');
    expect(field?.type).toBe('password');
    button('Connect')?.click();
    expect(a.claudeConnect).not.toHaveBeenCalled();
    if (field) field.value = ' http://127.0.0.1:47616#abc ';
    button('Connect')?.click();
    expect(a.claudeConnect).toHaveBeenCalledWith('http://127.0.0.1:47616#abc');
  });

  it('UC-37 steps 3 and 4: connected, the tab names the workspace and shows the conversation in order', async () => {
    const events = numbered([
      { kind: 'prompt', text: 'What does build.mjs do?' },
      { kind: 'tool', name: 'Read', about: 'extension-next/build.mjs' },
      { kind: 'text', text: 'It builds two things.\n\n```js\nawait build' },
      { kind: 'text', text: '(options);\n```\nThat is all.' },
      { kind: 'done', outcome: 'ok', error: null },
    ]);
    const { root, text } = render(await snapshotOf(), uiOf({ ...SHOWN, events, next: 5 }));
    expect(text()).toContain('Claude Code in payments-api');
    const log = root.querySelector('#claude-log');
    expect(log?.getAttribute('role')).toBe('log');
    expect(Array.from(log?.children ?? []).map((el) => el.className.split(' ')[0])).toEqual(['cl-prompt', 'cl-tool', 'cl-text']);
    expect(log?.querySelector('.cl-prompt')?.textContent).toBe('YouWhat does build.mjs do?');
    expect(log?.querySelector('.cl-tool')?.textContent).toBe('Read extension-next/build.mjs');
    // The pieces of one answer are one text, and what is fenced is shown as code.
    expect(log?.querySelector('.cl-text pre')?.textContent).toBe('await build(options);\n');
    expect(log?.querySelector('.cl-text')?.textContent).toBe('It builds two things.await build(options);\nThat is all.');
    // What Claude wrote is text, never markup.
    const tricky = render(await snapshotOf(), uiOf({ ...SHOWN, events: numbered([{ kind: 'text', text: '<img src=x onerror=alert(1)>' }]), next: 1 }));
    expect(tricky.root.querySelector('#claude-log img')).toBeNull();
    expect(tricky.root.querySelector('.cl-text')?.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('UC-37 step 3: Send and Enter send the prompt; Shift with Enter is a new line', async () => {
    const { root, a, button } = render(await snapshotOf(), uiOf({ ...SHOWN, draft: 'Explain the bridge' }));
    const field = root.querySelector<HTMLTextAreaElement>('textarea[name="prompt"]');
    expect(field?.value).toBe('Explain the bridge');
    if (field) field.value = 'Explain the bridge, briefly';
    field?.dispatchEvent(new Event('input', { bubbles: true }));
    expect(a.claudeDraft).toHaveBeenLastCalledWith('Explain the bridge, briefly');
    field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
    expect(a.claudeSend).not.toHaveBeenCalled();
    field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    button('Send')?.click();
    expect(a.claudeSend).toHaveBeenCalledTimes(2);
    expect(button('Stop')).toBeUndefined();
  });

  it('UC-37 A1 and A2: while Claude works the tab says so and offers Stop instead of Send', async () => {
    const events = numbered([{ kind: 'prompt', text: 'Run the tests' }, { kind: 'text', text: 'Running' }]);
    const { a, button, text } = render(await snapshotOf(), uiOf({ ...WORKING, events, next: 2 }));
    expect(text()).toContain('Claude is working…');
    expect(button('Send')).toBeUndefined();
    button('Stop')?.click();
    expect(a.claudeStop).toHaveBeenCalled();
    // UC-37 A8: another conversation can be started while Claude works in this one.
    expect(button('New conversation')?.disabled).toBe(false);
  });

  it('UC-37 A3: a tool that was not allowed is named, with where that is decided; a turn that failed or was stopped says so', async () => {
    const events = numbered([
      { kind: 'prompt', text: 'Write a note' },
      { kind: 'tool', name: 'Write', about: 'note.txt' },
      { kind: 'denied', name: 'Write', about: 'note.txt' },
      { kind: 'done', outcome: 'ok', error: null },
      { kind: 'prompt', text: 'Again' },
      { kind: 'done', outcome: 'failed', error: 'API Error: 403 The security token included in the request is expired' },
      { kind: 'prompt', text: 'Once more' },
      { kind: 'done', outcome: 'stopped', error: null },
    ]);
    const { root, text } = render(await snapshotOf(), uiOf({ ...SHOWN, events, next: 8 }));
    expect(root.querySelector('.cl-denied')?.textContent).toBe('Not allowed: Write note.txt');
    expect(text()).toContain('What Claude Code may do without asking is set in Claude Code\'s own settings in the workspace.');
    expect(root.querySelector('.cl-failed')?.textContent).toBe('Claude Code failed: API Error: 403 The security token included in the request is expired');
    expect(root.querySelector('.cl-stopped')?.textContent).toBe('Stopped.');
  });

  it('UC-37 A4, A5 and A6: a new conversation, "Open in VS Code" and Disconnect are one click each', async () => {
    const { a, button } = render(await snapshotOf(), uiOf({ ...SHOWN, events: numbered([{ kind: 'prompt', text: 'Hi' }, { kind: 'done', outcome: 'ok', error: null }]), next: 2 }));
    button('New conversation')?.click();
    button('Open in VS Code')?.click();
    button('Disconnect')?.click();
    expect(a.claudeNew).toHaveBeenCalled();
    expect(a.claudeOpen).toHaveBeenCalled();
    expect(a.claudeDisconnect).toHaveBeenCalled();
  });

  it('UC-37 E1 and E3: when VS Code does not answer or refuses the code, the tab says which, and offers to try again or to connect anew', async () => {
    const lost = render(await snapshotOf(), uiOf({ link: { state: 'lost', reason: 'unreachable', address: '127.0.0.1:47616', workspace: 'payments-api' } }));
    expect(lost.root.querySelector('[role="alert"]')?.textContent).toMatch(/^VS Code does not answer at 127\.0\.0\.1:47616\./);
    lost.button('Try again')?.click();
    expect(lost.a.claudeRetry).toHaveBeenCalled();
    lost.button('Connect with a new code')?.click();
    expect(lost.a.claudeDisconnect).toHaveBeenCalled();
    expect(lost.root.querySelector('textarea')).toBeNull();
    const refused = render(await snapshotOf(), uiOf({ link: { state: 'lost', reason: 'code_invalid', address: '127.0.0.1:47616', workspace: 'payments-api' } }));
    expect(refused.root.querySelector('[role="alert"]')?.textContent).toMatch(/^VS Code refuses the code\./);
    const wrong = render(await snapshotOf(), uiOf({ link: { state: 'none' }, error: 'not_a_code' }));
    expect(wrong.root.querySelector('[role="alert"]')?.textContent).toMatch(/^This is not a connection code\./);
  });

  it('UC-37 A1: events read later are added; a conversation that was forgotten or restarted in VS Code is taken anew', () => {
    const [a, b, c] = numbered([{ kind: 'prompt', text: 'One' }, { kind: 'text', text: 'Two' }, { kind: 'done', outcome: 'ok', error: null }]) as [BridgeEvent, BridgeEvent, BridgeEvent];
    const working = [listed('one', 'One', true, 2)];
    const first = applyEvents({ ...EMPTY_CLAUDE, ...WORKING }, 'one', { events: [a, b], first: 0, next: 2, running: true, sessions: working });
    expect(first).toMatchObject({ events: [a, b], next: 2, selected: 'one', link: { sessions: working } });
    const idle = [listed('one', 'One', false, 3)];
    const second = applyEvents(first, 'one', { events: [b, c], first: 0, next: 3, running: false, sessions: idle });
    expect(second).toMatchObject({ events: [a, b, c], next: 3, link: { sessions: idle } });
    // What VS Code no longer keeps of a long conversation is not shown here either.
    expect(applyEvents(second, 'one', { events: [], first: 2, next: 3, running: false, sessions: idle }).events).toEqual([c]);
    // VS Code's window was loaded again and the same conversation is there with numbers that start over: the tab asks from the start.
    expect(applyEvents(second, 'one', { events: [], first: 0, next: 0, running: false, sessions: [listed('one')] })).toMatchObject({ events: [], next: 0 });
    // The conversation is gone in VS Code, closed from another window or with the window itself: the first of the list is shown, from its start.
    expect(applySessions(second, [listed('two', 'Another')])).toMatchObject({ selected: 'two', events: [], next: 0, link: { sessions: [{ id: 'two' }] } });
    expect(applySessions(second, [])).toMatchObject({ selected: null, events: [], next: 0, link: { sessions: [] } });
  });

  it('UC-37 A1: while Claude writes, only the conversation is drawn again: the prompt being typed is not touched', async () => {
    const s = await snapshotOf();
    const ui = uiOf({ ...WORKING, events: numbered([{ kind: 'prompt', text: 'Go' }]), next: 1 });
    const parts = claudeParts(s, ui, actionsOf());
    expect(Object.keys(parts).sort()).toEqual(['actions', 'head', 'log']);
    expect([parts.head.id, parts.log.id, parts.actions.id]).toEqual(['claude-head', 'claude-log', 'claude-actions']);
    expect(parts.log.querySelector('textarea')).toBeNull();
  });

  it('UC-37 A8: the conversations are listed above the one that is shown, each by its title, and the one that is shown is marked', async () => {
    const sessions = [listed('b', 'Fix the build', true, 4), listed('a', 'Explain the bridge', false, 3), listed('c')];
    const { root, tabs, text } = render(await snapshotOf(), uiOf({ link: linked(...sessions), selected: 'a', events: numbered([{ kind: 'prompt', text: 'Explain the bridge' }]), next: 1 }));
    const list = root.querySelector('[role="tablist"]');
    expect(list?.getAttribute('aria-label')).toBe('Conversations with Claude Code');
    expect(list?.getAttribute('aria-orientation')).toBe('vertical');
    // In the order VS Code lists them: the view sorts nothing.
    expect(tabs().map((tab) => tab.querySelector('.cl-title')?.textContent)).toEqual(['Fix the build', 'Explain the bridge', 'New conversation']);
    expect(tabs().map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
    // One stop for the Tab key, on the one that is shown; the arrows do the rest.
    expect(tabs().map((tab) => tab.tabIndex)).toEqual([-1, 0, -1]);
    expect(tabs().every((tab) => tab.getAttribute('aria-controls') === 'claude-log')).toBe(true);
    // The list is above the conversation.
    const log = root.querySelector('#claude-log');
    expect(list && log ? list.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING : 0).toBeTruthy();
    expect(log?.querySelector('.cl-prompt')?.textContent).toBe('YouExplain the bridge');
    expect(text()).not.toContain('Nothing yet.');
  });

  it('UC-37 A8: where Claude is working, the list says so with the wheel and in words, also for a conversation that is not shown', async () => {
    const sessions = [listed('b', 'Fix the build', true, 4), listed('a', 'Explain the bridge', false, 3)];
    const { root, tabs, button } = render(await snapshotOf(), uiOf({ link: linked(...sessions), selected: 'a', events: numbered([{ kind: 'prompt', text: 'Explain the bridge' }, { kind: 'done', outcome: 'ok', error: null }]), next: 2 }));
    const [working, quiet] = tabs();
    // Never colour alone: the words are there, and the wheel is a drawing beside them.
    expect(working?.querySelector('.cl-mark')?.textContent).toBe('Working');
    expect(working?.querySelector('.cl-mark svg.ic-wheel')).not.toBeNull();
    expect(working?.querySelector('.cl-mark')?.getAttribute('title')).toBe('Claude is working in this conversation');
    expect(working?.textContent).toBe('Fix the buildWorking');
    expect(quiet?.querySelector('.cl-mark')).toBeNull();
    expect(quiet?.querySelector('svg.ic-wheel')).toBeNull();
    expect(quiet?.textContent).toBe('Explain the bridge');
    // The conversation that is shown is quiet: it offers Send, and does not say that Claude is working in it.
    expect(root.querySelector('#claude-log .cl-working')).toBeNull();
    expect(button('Send')).toBeDefined();
    expect(button('Stop')).toBeUndefined();
    // Shown, the one where Claude works says so in the conversation too, and offers Stop.
    const other = render(await snapshotOf(), uiOf({ link: linked(...sessions), selected: 'b', events: numbered([{ kind: 'prompt', text: 'Fix the build' }]), next: 1 }));
    expect(other.root.querySelector('#claude-log .cl-working')?.textContent).toBe('Claude is working…');
    expect(other.button('Stop')).toBeDefined();
    expect(other.button('Send')).toBeUndefined();
  });

  it('UC-37 A8: a click on a conversation shows it, and the arrow keys go through the list', async () => {
    const sessions = [listed('b', 'Fix the build', true), listed('a', 'Explain the bridge'), listed('c')];
    const { a, tabs } = render(await snapshotOf(), uiOf({ link: linked(...sessions), selected: 'a' }));
    tabs()[2]?.click();
    expect(a.claudeSelect).toHaveBeenLastCalledWith('c');
    const press = (at: number, key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      tabs()[at]?.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(press(1, 'ArrowDown')).toBe(true);
    expect(a.claudeSelect).toHaveBeenLastCalledWith('c');
    press(1, 'ArrowUp');
    expect(a.claudeSelect).toHaveBeenLastCalledWith('b');
    // From the last to the first, and back.
    press(2, 'ArrowDown');
    expect(a.claudeSelect).toHaveBeenLastCalledWith('b');
    press(0, 'ArrowUp');
    expect(a.claudeSelect).toHaveBeenLastCalledWith('c');
    press(1, 'End');
    expect(a.claudeSelect).toHaveBeenLastCalledWith('c');
    press(1, 'Home');
    expect(a.claudeSelect).toHaveBeenLastCalledWith('b');
    // Any other key is left to the browser.
    const calls = vi.mocked(a.claudeSelect).mock.calls.length;
    expect(press(1, 'a')).toBe(false);
    expect(a.claudeSelect).toHaveBeenCalledTimes(calls);
    expect(a.claudeClose).not.toHaveBeenCalled();
  });

  it('UC-37 A9: each conversation can be closed, with its own button and with the Delete key', async () => {
    const sessions = [listed('b', 'Fix the build', true), listed('a', 'Explain the bridge'), listed('c')];
    const { a, button, tabs } = render(await snapshotOf(), uiOf({ link: linked(...sessions), selected: 'a' }));
    button('Close conversation: Fix the build')?.click();
    expect(a.claudeClose).toHaveBeenLastCalledWith('b');
    button('Close conversation: New conversation')?.click();
    expect(a.claudeClose).toHaveBeenLastCalledWith('c');
    tabs()[1]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
    expect(a.claudeClose).toHaveBeenLastCalledWith('a');
    expect(a.claudeClose).toHaveBeenCalledTimes(3);
    expect(a.claudeSelect).not.toHaveBeenCalled();
  });

  it('UC-37 A8: a title is shown as text, never as markup', async () => {
    const tricky = '<img src=x onerror=alert(1)>';
    const { root, tabs, button } = render(await snapshotOf(), uiOf({ link: linked(listed('x', tricky, true)), selected: 'x' }));
    expect(root.querySelector('[role="tablist"] img')).toBeNull();
    expect(tabs()[0]?.querySelector('.cl-title')?.textContent).toBe(tricky);
    expect(tabs()[0]?.getAttribute('title')).toBe(tricky);
    expect(button(`Close conversation: ${tricky}`)).toBeDefined();
  });

  it('UC-37 A8: with no conversation there is no list, and a prompt can be written all the same: it starts one', async () => {
    const { root, a, button, tabs, text } = render(await snapshotOf(), uiOf({ link: linked(), draft: 'Hello' }));
    expect(root.querySelector('[role="tablist"]')).toBeNull();
    expect(tabs()).toEqual([]);
    expect(text()).toContain('Nothing yet.');
    expect(button('New conversation')?.disabled).toBe(false);
    // There is nothing to show in VS Code yet.
    expect(button('Open in VS Code')?.disabled).toBe(true);
    button('Send')?.click();
    expect(a.claudeSend).toHaveBeenCalled();
  });

  it('UC-37 A8: the list that comes with the events is the one the tab shows, and events are added to the conversation they belong to only', () => {
    const [a, b] = numbered([{ kind: 'prompt', text: 'One' }, { kind: 'text', text: 'Two' }]) as [BridgeEvent, BridgeEvent];
    const before = { ...EMPTY_CLAUDE, link: linked(listed('one', 'One', true, 1), listed('two', 'Two')), selected: 'one', events: [a], next: 1 };
    // Read for "one", which is shown: its events are added, and the list says that Claude now works in "two" as well.
    const both = [listed('two', 'Two', true, 1), listed('one', 'One', true, 2)];
    expect(applyEvents(before, 'one', { events: [b], first: 0, next: 2, running: true, sessions: both })).toMatchObject({ selected: 'one', events: [a, b], next: 2, link: { sessions: both } });
    // An answer that was asked for "two" before the member went back to "one": only its list is taken.
    const late = applyEvents(before, 'two', { events: [{ n: 0, kind: 'prompt', text: 'Other' }], first: 0, next: 1, running: true, sessions: both });
    expect(late).toMatchObject({ selected: 'one', events: [a], next: 1, link: { sessions: both } });
    // Another conversation is shown from its start; the one that is shown already stays as it is.
    expect(selectSession(late, 'two')).toMatchObject({ selected: 'two', events: [], next: 0, error: null });
    expect(selectSession(late, 'one')).toBe(late);
    // The first list after connecting: the first of it is shown.
    expect(applySessions({ ...EMPTY_CLAUDE, link: linked() }, both)).toMatchObject({ selected: 'two', events: [], next: 0 });
    // Not connected: there is no list to keep.
    expect(applySessions({ ...EMPTY_CLAUDE, link: { state: 'none' } }, both)).toMatchObject({ selected: null, link: { state: 'none' } });
  });

  it('UC-37 E6 and E7: a ninth conversation, and a Balto in VS Code that has to be updated, are said in words', async () => {
    expect(claudeWords('too_many')).toBe('There are 8 conversations already. Close one to start another.');
    const full = render(await snapshotOf(), uiOf({ ...SHOWN, error: 'too_many' }));
    expect(full.root.querySelector('[role="alert"]')?.textContent).toBe('There are 8 conversations already. Close one to start another.');
    const old = render(await snapshotOf(), uiOf({ link: { state: 'lost', reason: 'bridge_old', address: '127.0.0.1:47616', workspace: 'payments-api' } }));
    expect(old.root.querySelector('[role="alert"]')?.textContent).toBe('Balto in VS Code is older than this Balto and has to be updated. Update Balto in that VS Code window, then try again.');
    expect(old.button('Try again')).toBeDefined();
    expect(old.root.querySelector('textarea')).toBeNull();
    const refused = render(await snapshotOf(), uiOf({ link: { state: 'none' }, error: 'bridge_old' }));
    expect(refused.root.querySelector('[role="alert"]')?.textContent).toMatch(/^Balto in VS Code is older than this Balto and has to be updated\./);
  });

  it('a redraw of the whole view keeps the caret in a text area, as it does in a field', () => {
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    const area = () => Object.assign(document.createElement('textarea'), { value: 'one two three' });
    const first = area();
    first.dataset.fid = 'claude-prompt';
    mount(root, first);
    first.focus();
    first.setSelectionRange(4, 7);
    const second = area();
    second.dataset.fid = 'claude-prompt';
    mount(root, second);
    expect(document.activeElement).toBe(second);
    expect([second.selectionStart, second.selectionEnd]).toEqual([4, 7]);
  });
});
