// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { normalise, presetModes } from '../policy/policy';
import type { PendingView, State } from '../engine/jura';
import { line } from '../engine/log';
import { FIRST_PROMPTS } from '../engine/store';
import type { BridgeEvent } from '../shared/protocol';
import { accessScreen } from './access';
import { settingsScreen } from './settings';
import { activityScreen } from './activity';
import { agentScreen } from './agent';
import { applyEvents, fill, INITIAL, view } from './app';
import { mayFocusCard, tick } from './card';
import { commands, matching, paletteView } from './palette';
import { setupScreen } from './setup';
import { mount } from './dom';
import { markdown } from './markdown';
import type { Actions, UiState } from './types';

const JIRA = 'https://jira.example/jira';
const S1 = '11111111-1111-4111-8111-111111111111';
const S2 = '22222222-2222-4222-8222-222222222222';
const links = { jira: JIRA, issue: (k: string) => (k.startsWith('ATK-') ? `${JIRA}/browse/${k}` : null) };

function stateOf(patch: Partial<State> = {}): State {
  return {
    jira: { base: JIRA, user: { name: 'teo', displayName: 'Teo' } },
    policy: normalise({ projects: ['ATK'], operations: presetModes('ask') }),
    link: { state: 'connected', address: '127.0.0.1:47816', name: 'work', sessions: [
      { id: S1, title: 'Triage bugs', running: true, next: 3, startedAt: '2026-12-14T08:00:00Z', lastAt: '2026-12-14T09:00:00Z' },
      { id: S2, title: 'Sprint summary', running: false, next: 2, startedAt: '2026-12-14T07:00:00Z', lastAt: '2026-12-14T08:00:00Z' },
    ] },
    pending: [],
    modes: { [S1]: 'act' },
    trusted: {},
    health: 'ok',
    prompts: FIRST_PROMPTS,
    settings: { theme: 'system', viaTab: false, quiet: [] },
    ...patch,
  };
}
const ui = (patch: Partial<UiState> = {}): UiState => ({ ...INITIAL, state: stateOf(), selected: S1, now: Date.parse('2026-12-14T09:00:00Z'), ...patch });
type Spies = { [K in keyof Actions]: Actions[K] & ReturnType<typeof vi.fn> };
const actions = (): Spies => new Proxy({} as Record<string, ReturnType<typeof vi.fn>>, { get: (t, k: string) => (t[k] ??= vi.fn()) }) as unknown as Spies;
const pendingOf = (patch: Partial<PendingView> = {}): PendingView => ({ id: 'c1', session: S1, tool: 'edit_issue', words: "Edit an issue's fields", preview: { title: "Edit an issue's fields", issue: { key: 'ATK-2', summary: 'Crash on save' }, lines: [{ label: 'Components', before: 'none', after: 'Authentication' }], text: null, request: null }, at: '2026-12-14T09:00:00Z', expires: '2026-12-14T09:10:00Z', reason: 'ask', askOnly: false, ...patch });
/** The text a reader sees: each piece apart. */
const text = (el: Element): string => {
  const parts: string[] = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.textContent?.trim()) parts.push(n.textContent.trim());
  return parts.join(' ').replace(/\s+/g, ' ');
};

describe('Claude\'s text (JA-03.6, JR-10)', () => {
  it('JR-10: markup in Claude\'s text is shown as text, never run', () => {
    const el = markdown('<img src=x onerror=alert(1)> **bold** <script>alert(2)</script>', links);
    expect(el.querySelector('img, script')).toBeNull();
    expect(text(el)).toContain('<img src=x onerror=alert(1)>');
    expect(el.querySelector('strong')?.textContent).toBe('bold');
  });

  it('JA-03.6: a link is a link only to your Jira; a key in scope links to its issue', () => {
    const el = markdown('See [the issue](https://jira.example/jira/browse/ATK-1), [phish](https://evil.example/login), javascript:alert(1), ATK-2 and SEC-1.', links);
    const hrefs = [...el.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['https://jira.example/jira/browse/ATK-1', `${JIRA}/browse/ATK-2`]);
    expect(text(el)).toContain('phish (https://evil.example/login)');
    expect([...el.querySelectorAll('a')].every((a) => a.getAttribute('rel')?.includes('noreferrer'))).toBe(true);
  });

  it('JA-03.6: headings, lists, tables and code', () => {
    const el = markdown('## Result\n\n- one\n- two\n\n| Key | Status |\n|---|---|\n| ATK-1 | Done |\n\n```\ncode <b>\n```', links);
    expect(el.querySelector('h4')?.textContent).toBe('Result');
    expect(el.querySelectorAll('li')).toHaveLength(2);
    expect(el.querySelector('td a')?.textContent).toBe('ATK-1');
    expect(el.querySelector('pre code')?.textContent).toBe('code <b>');
  });
});

const click = (el: Element, fid: string) => (el.querySelector(`[data-fid="${fid}"]`) as HTMLElement).click();
const key = (el: Element, init: KeyboardEventInit) => el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));

describe('the conversation (JA-03, JA-05, JA-08)', () => {
  const events: BridgeEvent[] = [
    { n: 0, kind: 'prompt', text: 'Give the bugs a component', at: '2026-12-14T08:58:48Z' },
    { n: 1, kind: 'call', id: 'r1', tool: 'search', about: 'type = Bug' },
    { n: 2, kind: 'outcome', id: 'r1', ok: true, note: '3 issues', code: null },
    { n: 3, kind: 'call', id: 'r2', tool: 'get_issue', about: 'ATK-2' },
    { n: 4, kind: 'outcome', id: 'r2', ok: true, note: '', code: null },
    { n: 5, kind: 'call', id: 'r3', tool: 'get_issue', about: 'ATK-3' },
    { n: 6, kind: 'outcome', id: 'r3', ok: true, note: '', code: null },
    { n: 7, kind: 'call', id: 'r4', tool: 'get_issue', about: 'SEC-1' },
    { n: 8, kind: 'outcome', id: 'r4', ok: false, note: 'not allowed: outside the scope', code: 'out_of_scope' },
    { n: 9, kind: 'text', text: 'ATK-2 needs **Authentication**.' },
    { n: 10, kind: 'call', id: 'c1', tool: 'edit_issue', about: 'ATK-2' },
  ];
  const ended: BridgeEvent[] = [...events, { n: 11, kind: 'outcome', id: 'c1', ok: true, note: 'approved', code: null }, { n: 12, kind: 'call', id: 'c2', tool: 'add_comment', about: 'ATK-3' }, { n: 13, kind: 'outcome', id: 'c2', ok: false, note: 'denied: not now.', code: 'denied' }, { n: 14, kind: 'done', outcome: 'ok', error: null, at: '2026-12-14T09:00:00Z' }];

  it('JA-05.7: each call is a row: the operation, what it is about, how it ended', () => {
    const el = agentScreen(ui({ events: ended }), actions());
    expect(text(el.querySelector('[data-call="c1"]')!)).toBe("Edit an issue's fields ATK-2 you approved");
    expect(el.querySelector('[data-call="c1"] a.key')?.getAttribute('href')).toBe(`${JIRA}/browse/ATK-2`);
    expect(text(el.querySelector('[data-call="c2"]')!)).toBe('Add a comment ATK-3 you denied: not now.');
  });

  it('JA-05.10: a stopped call says at which step of the gate it stopped, in words and as a trace', () => {
    const el = agentScreen(ui({ events }), actions());
    const stopped = el.querySelector('[data-call="r4"]')!;
    expect(text(stopped)).toBe('Read an issue SEC-1 stopped at Scope');
    expect(stopped.className).toContain('stopped');
    const trace = stopped.querySelector('.trace')!;
    expect(trace.getAttribute('aria-label')).toBe('stopped at step 3 of 6, Scope');
    expect([...trace.children].map((c) => c.className)).toEqual(['', '', 'at', 'un', 'un', 'un']);
    // An outcome without a code, as an older bridge sends it, keeps its words.
    const old = events.map((e) => (e.kind === 'outcome' && e.id === 'r4' ? { n: e.n, kind: e.kind, id: e.id, ok: e.ok, note: e.note } : e));
    expect(text(agentScreen(ui({ events: old }), actions()).querySelector('[data-call="r4"]')!)).toBe('Read an issue SEC-1 not allowed: outside the scope');
  });

  it('JA-05.11: reads that went through, in a row, fold into one row with their counts, and open', () => {
    const a = actions();
    const el = agentScreen(ui({ events }), a);
    const fold = el.querySelector('.step.fold')!;
    expect(text(fold)).toBe('Read 3 things in ATK 1 search · 2 issues');
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('[data-call="r2"]')).toBeNull();
    (fold as HTMLElement).click();
    expect(a.toggle).toHaveBeenCalledWith('fold-r1');
    const open = agentScreen(ui({ events, toggled: ['fold-r1'] }), actions());
    expect(open.querySelector('.step.fold')?.getAttribute('aria-expanded')).toBe('true');
    expect(text(open.querySelector('[data-call="r1"]')!)).toBe('Search issues type = Bug 3 issues');
  });

  it('JA-05.11: a change, a stopped call and a call that waits are never folded', () => {
    const el = agentScreen(ui({ events: ended }), actions());
    for (const id of ['r4', 'c1', 'c2']) expect(el.querySelector(`[data-call="${id}"]`), id).not.toBeNull();
    const waiting = agentScreen(ui({ events }), actions());
    expect(waiting.querySelector('[data-call="c1"]')?.className).toContain('waits');
    // One read alone stays a row.
    expect(agentScreen(ui({ events: events.slice(0, 3) }), actions()).querySelector('.step.fold')).toBeNull();
  });

  it('JA-03.8: a turn that ended shows its receipt: reads, changes, stopped, and when. Counts only', () => {
    const el = agentScreen(ui({ events: ended }), actions());
    const receipt = el.querySelector('.receipt')!;
    expect(text(receipt)).toMatch(/^3 reads · 1 change · 2 stopped \d\d:\d\d · 1 min 12 s$/);
    expect(text(receipt)).not.toContain('Authentication');
    const none = agentScreen(ui({ events: [events[0]!, { n: 1, kind: 'text', text: 'Hello.' }, { n: 2, kind: 'done', outcome: 'stopped', error: null }] }), actions());
    expect(text(none.querySelector('.receipt')!)).toBe('Stopped · no call to Jira');
  });

  it('JA-03.9: while Claude works the status names the operation on its way; while a card waits, that it is your move', () => {
    const onItsWay = agentScreen(ui({ events: [...events.slice(0, 3), { n: 3, kind: 'call', id: 'r9', tool: 'list_comments', about: 'ATK-2' }] }), actions());
    expect(text(onItsWay.querySelector('.working')!)).toBe('Read comments…');
    expect(text(agentScreen(ui({ events: events.slice(0, 10) }), actions()).querySelector('.working')!)).toBe('Claude is writing…');
    const waits = agentScreen(ui({ events, state: stateOf({ pending: [pendingOf()] }) }), actions());
    expect(text(waits.querySelector('.working')!)).toBe('Waiting for you Claude holds · 0:00');
    // No turn runs: no status.
    const idle = stateOf();
    if (idle.link.state === 'connected') idle.link.sessions[0]!.running = false;
    expect(agentScreen(ui({ events: ended, state: idle }), actions()).querySelector('.working')).toBeNull();
  });

  it('JA-08.1, JA-08.2: a change that waits has its card where the call is, with each field before and after', () => {
    const el = agentScreen(ui({ events, state: stateOf({ pending: [pendingOf()] }) }), actions());
    const card = el.querySelector('[data-approval="c1"]')!;
    expect(card.previousElementSibling?.getAttribute('data-call')).toBe('c1');
    expect(text(card)).toContain('Claude asks');
    expect(text(card)).toContain('ATK-2 Crash on save');
    expect(text(card.querySelector('.fields')!)).toBe('Components none → Authentication');
    expect(text(el.querySelector('[data-call="c1"]')!)).toContain('waits for you');
  });

  it('JA-08.2: a comment is shown whole; a request whole', () => {
    const body = 'Line one\n\nLine two, to the end.';
    const comment = pendingOf({ tool: 'add_comment', words: 'Add a comment', preview: { title: 'Add a comment', issue: { key: 'ATK-2', summary: 'Crash on save' }, lines: [], text: { label: 'Comment', value: body }, request: null } });
    const el = agentScreen(ui({ state: stateOf({ pending: [comment] }) }), actions());
    expect(el.querySelector('[data-text="whole"]')?.textContent).toBe(body);
    const request = pendingOf({ tool: 'request', words: 'Any other request', askOnly: true, preview: { title: 'Any other request', issue: null, lines: [], text: null, request: { method: 'POST', path: '/rest/api/2/issue/ATK-1/watchers', query: '', body: '"teo"' } } });
    expect(agentScreen(ui({ state: stateOf({ pending: [request] }) }), actions()).querySelector('.to-jira.mono')?.textContent).toBe('POST /rest/api/2/issue/ATK-1/watchers\n\n"teo"');
  });

  it('JA-08.3: approve sends only the call\'s id', () => {
    const a = actions();
    click(agentScreen(ui({ events, state: stateOf({ pending: [pendingOf()] }) }), a), 'approve-c1');
    expect(a.approve).toHaveBeenCalledWith('c1');
  });

  it('JA-08.4: the same act for all the calls alike, and "don\'t ask again"; neither for an ask-only operation', () => {
    const two = [pendingOf(), pendingOf({ id: 'c2' })];
    const a = actions();
    const el = agentScreen(ui({ events, state: stateOf({ pending: two }) }), a);
    expect(el.querySelector('[data-fid="approve-all-c1"]')?.textContent).toBe('Save all 2');
    click(el, 'approve-all-c1');
    expect(a.approve).toHaveBeenCalledWith('c1', { all: true });
    expect(text(el.querySelector('[data-approval="c1"] .ask-time')!)).toBe('1 of 2 · 10:00 left');
    const open = agentScreen(ui({ events, menu: 'card-c1', state: stateOf({ pending: two }) }), a);
    const trust = open.querySelector('[data-menu="card-c1"] [role="menuitem"]') as HTMLElement;
    expect(trust.textContent).toBe("Save changes, and don't ask again in this conversation");
    trust.click();
    expect(a.approve).toHaveBeenCalledWith('c1', { trust: true });
    const askOnly = agentScreen(ui({ state: stateOf({ pending: [pendingOf({ id: 'd1', tool: 'delete_issue', askOnly: true }), pendingOf({ id: 'd2', tool: 'delete_issue', askOnly: true })] }) }), actions());
    expect(askOnly.querySelector('[data-fid^="approve-all"], [data-fid^="more-"]')).toBeNull();
  });

  it('JA-08.5, JA-08.10: the card shows the time left from the moment it appears, as a line and in words', () => {
    const half = agentScreen(ui({ events, now: Date.parse('2026-12-14T09:05:00Z'), state: stateOf({ pending: [pendingOf()] }) }), actions()).querySelector('[data-approval="c1"]') as HTMLElement;
    expect(half.style.getPropertyValue('--left')).toBe('50.0%');
    expect(text(half.querySelector('.ask-time')!)).toBe('5:00 left');
    expect(half.className).not.toContain('late');
    const last = agentScreen(ui({ events, now: Date.parse('2026-12-14T09:09:15Z'), state: stateOf({ pending: [pendingOf()] }) }), actions()).querySelector('[data-approval="c1"]') as HTMLElement;
    expect(text(last.querySelector('.ask-time')!)).toBe('0:45 left');
    expect(last.className).toContain('late');
    expect(last.querySelector('.ask-time')?.getAttribute('role')).toBe('timer');
  });

  it('JA-08.9: the card\'s first button names the act, and its title the act and its object', () => {
    const comment = pendingOf({ tool: 'add_comment', words: 'Add a comment', preview: { title: 'Add a comment', issue: { key: 'ATK-2', summary: 'Crash on save' }, lines: [], text: { label: 'Comment', value: 'Hello' }, request: null } });
    const el = agentScreen(ui({ state: stateOf({ pending: [comment] }) }), actions());
    expect(el.querySelector('[data-fid="approve-c1"]')?.firstChild?.textContent).toBe('Post comment');
    expect(el.querySelector('.ask h4')?.textContent).toBe('Add a comment to ATK-2');
    const del = pendingOf({ id: 'd1', tool: 'delete_comment', words: 'Delete a comment', askOnly: true, preview: { title: 'Delete a comment', issue: { key: 'ATK-7', summary: 'Export drops the last row' }, lines: [], text: { label: 'Comment', value: 'Duplicate?' }, request: null } });
    const gone = agentScreen(ui({ state: stateOf({ pending: [del] }) }), actions());
    expect(gone.querySelector('[data-fid="approve-d1"]')?.firstChild?.textContent).toBe('Delete comment');
    expect(gone.querySelector('[data-fid="approve-d1"]')?.className).toContain('del');
    expect(text(gone.querySelector('.ask')!)).toContain('Claude asks to delete');
    expect(text(gone.querySelector('.ask')!)).toContain('Jira cannot bring it back. Deleting always asks.');
    expect(gone.querySelector('[data-text="whole"]')?.className).toContain('out');
  });

  it('JA-08.11: a changed text is shown whole with what went out and what came in marked; the new text can be read alone', () => {
    const before = 'The app crashes sometimes. Seen on 2.3.';
    const after = 'The app crashes with more than 50 pages. Seen on 2.3.';
    const edit = pendingOf({ preview: { title: "Edit an issue's fields", issue: { key: 'ATK-2', summary: 'Crash on save' }, lines: [{ label: 'Priority', before: 'Medium', after: 'High' }, { label: 'Description', before, after }], text: null, request: null } });
    const a = actions();
    const el = agentScreen(ui({ state: stateOf({ pending: [edit] }) }), a);
    expect(text(el.querySelector('.fields')!)).toBe('Priority Medium → High');
    const diff = el.querySelector('[data-text="diff"]')!;
    expect([...diff.querySelectorAll('del')].map((d) => d.textContent?.trim())).toEqual(['sometimes.']);
    expect([...diff.querySelectorAll('ins')].map((d) => d.textContent?.trim())).toEqual(['with more than 50 pages.']);
    expect([...diff.childNodes].filter((n) => (n as Element).tagName !== 'DEL').map((n) => n.textContent).join('')).toBe(after);
    expect(text(el.querySelector('.lab')!)).toContain('Description · 1 word out, 5 in');
    click(el, 'whole-c1-1');
    expect(a.toggle).toHaveBeenCalledWith('new-c1-1');
    const alone = agentScreen(ui({ toggled: ['new-c1-1'], state: stateOf({ pending: [edit] }) }), actions());
    expect(alone.querySelector('[data-text="after"]')?.textContent).toBe(after);
    expect(alone.querySelector('del, ins')).toBeNull();
  });

  it('JA-08.11: texts too long to compare are shown one under the other', () => {
    const long = Array.from({ length: 1300 }, (_, i) => `w${i}`).join(' ');
    const edit = pendingOf({ preview: { title: "Edit an issue's fields", issue: null, lines: [{ label: 'Description', before: long, after: `${long} more` }], text: null, request: null } });
    const el = agentScreen(ui({ state: stateOf({ pending: [edit] }) }), actions());
    expect(el.querySelector('[data-text="before"]')?.textContent).toBe(long);
    expect(el.querySelector('[data-text="after"]')?.textContent).toBe(`${long} more`);
  });

  it('JA-08.12: with the focus in a card, Ctrl or ⌘ with Enter does the act; Enter alone does nothing; Enter in the prompt sends', () => {
    const a = actions();
    const el = agentScreen(ui({ events, drafts: { [S1]: 'next' }, state: stateOf({ pending: [pendingOf()] }) }), a);
    const card = el.querySelector('[data-approval="c1"]') as HTMLElement;
    expect(card.getAttribute('role')).toBe('region');
    expect(card.getAttribute('tabindex')).toBe('-1');
    expect(el.querySelector('[autofocus]')).toBeNull();
    key(card, { key: 'Enter' });
    expect(a.approve).not.toHaveBeenCalled();
    key(el.querySelector('[data-fid="prompt"]')!, { key: 'Enter' });
    expect(a.send).toHaveBeenCalledTimes(1);
    expect(a.approve).not.toHaveBeenCalled();
    key(el.querySelector('[data-fid="prompt"]')!, { key: 'Enter', ctrlKey: true });
    expect(a.approve).not.toHaveBeenCalled();
    key(card.querySelector('[data-fid="deny-c1"]')!, { key: 'Enter', metaKey: true });
    expect(a.approve).toHaveBeenCalledWith('c1');
    key(card, { key: 'Backspace', ctrlKey: true });
    expect(a.denying).toHaveBeenCalledWith('c1');
  });

  it('JA-08.12: a card takes the focus only when nothing is being typed', () => {
    const field = document.createElement('textarea');
    expect(mayFocusCard(field)).toBe(true);
    field.value = 'half a prompt';
    expect(mayFocusCard(field)).toBe(false);
    expect(mayFocusCard(document.body)).toBe(true);
    expect(mayFocusCard(null)).toBe(true);
  });

  it('JA-08.3: Deny opens a reason, with reasons to start from; Claude gets what you wrote', () => {
    const a = actions();
    const el = agentScreen(ui({ denying: 'c1', state: stateOf({ pending: [pendingOf()] }) }), a);
    document.body.replaceChildren(el);
    click(el, 'why-c1-1');
    const field = el.querySelector('[data-fid="reason-c1"]') as HTMLInputElement;
    expect(field.value).toBe('Wrong issue');
    field.value = 'Wrong issue: ATK-3';
    click(el, 'deny-send-c1');
    expect(a.deny).toHaveBeenCalledWith('c1', 'Wrong issue: ATK-3');
  });

  it('JA-08.10: the time moves on where it stands, each second, without the view being drawn again', () => {
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    mount(root, agentScreen(ui({ events, denying: 'c1', state: stateOf({ pending: [pendingOf(), pendingOf({ id: 'c2' })] }) }), actions()));
    const card = root.querySelector('[data-approval="c1"]') as HTMLElement;
    const field = root.querySelector('[data-fid="reason-c1"]') as HTMLInputElement;
    field.value = 'not before the rel';
    tick(root, Date.parse('2026-12-14T09:05:00Z'));
    expect(root.querySelector('[data-approval="c1"]')).toBe(card);
    expect(root.querySelector('[data-fid="reason-c1"]')).toBe(field);
    expect(field.value).toBe('not before the rel');
    expect(card.style.getPropertyValue('--left')).toBe('50.0%');
    expect(text(card.querySelector('.ask-time')!)).toBe('1 of 2 · 5:00 left');
    expect(text(root.querySelector('.working')!)).toBe('Waiting for you 2 cards · Claude holds · 5:00');
    expect(card.className).not.toContain('late');
    tick(root, Date.parse('2026-12-14T09:09:30Z'));
    expect(card.className).toContain('late');
    expect(text(card.querySelector('.ask-time')!)).toBe('1 of 2 · 0:30 left');
  });

  it('JA-08.10: a reason being typed outlives a redraw of the view', () => {
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    const draw = (now: string) => mount(root, agentScreen(ui({ denying: 'c1', now: Date.parse(now), state: stateOf({ pending: [pendingOf()] }) }), actions()));
    draw('2026-12-14T09:00:00Z');
    const field = root.querySelector('[data-fid="reason-c1"]') as HTMLInputElement;
    field.value = 'not before the rel';
    field.focus();
    draw('2026-12-14T09:00:01Z');
    const again = root.querySelector('[data-fid="reason-c1"]') as HTMLInputElement;
    expect(again).not.toBe(field);
    expect(again.value).toBe('not before the rel');
    expect(document.activeElement).toBe(again);
  });

  it('JA-03.7: the conversation follows what is written; a place opens at its top', () => {
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    const tall = (el: Element) => Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 900 });
    mount(root, view(ui({ place: 'access', events }), actions()));
    const log = root.querySelector('[data-scroll="log"]') as HTMLElement;
    const access = root.querySelector('[data-scroll="access"]') as HTMLElement;
    // The conversation was read to its end; Access was scrolled part of the way.
    expect(log.dataset.follow).toBe('');
    expect(access.dataset.follow).toBeUndefined();
    tall(log);
    tall(access);
    access.scrollTop = 300;
    log.scrollTop = 900;
    const proto = Object.getPrototypeOf(HTMLElement.prototype) as object;
    const height = Object.getOwnPropertyDescriptor(proto, 'scrollHeight');
    Object.defineProperty(proto, 'scrollHeight', { configurable: true, get: () => 1200 });
    try {
      mount(root, view(ui({ place: 'access', events }), actions()));
    } finally {
      if (height) Object.defineProperty(proto, 'scrollHeight', height);
    }
    expect((root.querySelector('[data-scroll="log"]') as HTMLElement).scrollTop).toBe(1200);
    expect((root.querySelector('[data-scroll="access"]') as HTMLElement).scrollTop).toBe(300);
  });

  it('JA-08.1: approvals in another conversation are said, and counted on the switcher', () => {
    const state = stateOf({ pending: [pendingOf({ session: S2 })] });
    const el = view(ui({ state }), actions());
    expect(el.querySelector('.banner')?.textContent).toContain('1 approval waits in another conversation');
    expect(el.querySelector('.title .pip')?.textContent).toBe('1');
  });

  it('JA-04.2, JA-04.5: the header names the conversation; the switcher lists each, working or waiting for you, in a shape and in words', () => {
    const a = actions();
    const closed = view(ui({ state: stateOf({ pending: [pendingOf({ session: S2 })] }) }), a);
    expect(closed.querySelector('.title-name')?.textContent).toBe('Triage bugs');
    click(closed, 'switch');
    expect(a.menu).toHaveBeenCalledWith('switcher');
    const el = view(ui({ menu: 'switcher', state: stateOf({ pending: [pendingOf({ session: S2 })] }) }), a);
    const items = [...el.querySelectorAll('[data-menu="switcher"] [role="menuitem"]')];
    expect(items.map(text)).toEqual(['Triage bugs working', 'Sprint summary waits for you', 'New conversation', 'Close this conversation']);
    expect(items[0]?.getAttribute('aria-current')).toBe('true');
    expect(items[1]?.querySelector('.node')?.className).toContain('wait');
    (items[1] as HTMLElement).click();
    expect(a.select).toHaveBeenCalledWith(S2);
  });

  it('JA-09.1: the bar shows the mode; a new conversation is in Plan; Shift with Tab switches', () => {
    expect(agentScreen(ui(), actions()).querySelector('[data-fid="mode-act"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(agentScreen(ui({ selected: null }), actions()).querySelector('[data-fid="mode-plan"]')?.getAttribute('aria-pressed')).toBe('true');
    const a = actions();
    key(agentScreen(ui(), a).querySelector('[data-fid="prompt"]')!, { key: 'Tab', shiftKey: true });
    expect(a.setMode).toHaveBeenCalledWith('plan');
  });

  it('JA-06.9: the line above the prompt says what Claude may do now, and is hot exactly when a change needs no click', () => {
    const line = (state: State, selected: string | null = S1) => agentScreen(ui({ state, selected }), actions()).querySelector('[data-fid="scope"]') as HTMLElement;
    const asks = line(stateOf());
    expect(asks.dataset.heat).toBe('asks');
    expect(text(asks)).toBe('ATK reads · 13 kinds of change ask you');
    expect(line(stateOf({ modes: {} })).dataset.heat).toBe('cold');
    expect(text(line(stateOf({ modes: {} })))).toBe('ATK reads · changes nothing in Plan');
    const hot = line(stateOf({ policy: normalise({ projects: ['ATK'], boards: [3], operations: { ...presetModes('comment'), add_comment: 'allow' } }) }));
    expect(hot.dataset.heat).toBe('hot');
    expect(text(hot)).toBe('ATK · board 3 reads · comments without asking');
    expect(hot.querySelector('b')?.textContent).toBe('without asking');
    // What you stopped being asked about in this conversation, and only in it.
    const trusted = stateOf({ policy: normalise({ projects: ['ATK'], operations: presetModes('comment') }), trusted: { [S1]: ['add_comment'] }, modes: { [S1]: 'act', [S2]: 'act' } });
    expect(line(trusted).dataset.heat).toBe('hot');
    expect(line(trusted, S2).dataset.heat).toBe('asks');
    const a = actions();
    click(agentScreen(ui(), a), 'scope');
    expect(a.go).toHaveBeenCalledWith('access');
  });

  it('JA-10.1: the issue of the open tab is offered as a chip', () => {
    const a = actions();
    const el = agentScreen(ui({ context: { issue: 'ATK-7', board: null } }), a);
    const chip = el.querySelector('[data-fid="attach-issue"]') as HTMLButtonElement;
    expect(text(chip)).toBe('This issue ATK-7');
    chip.click();
    expect(a.attach).toHaveBeenCalledWith('issue');
  });

  it('JA-11.4: an empty conversation says the bounds, lists the kept prompts, and offers the open issue', () => {
    const a = actions();
    const el = agentScreen(ui({ selected: null, context: { issue: 'ATK-7', board: null }, lists: { projects: [{ key: 'ATK', name: 'Atlas Kit' }], boards: [], fields: [] } }), a);
    expect(text(el.querySelector('.hello h3')!)).toBe('What should Claude look at in Atlas Kit?');
    expect(text(el.querySelector('.hello')!)).toContain('This conversation is in Plan');
    expect([...el.querySelectorAll('.starter span')].map((x) => x.textContent)).toEqual(FIRST_PROMPTS.map((p) => p.name));
    click(el, 'starter-1');
    expect(a.usePrompt).toHaveBeenCalledWith(FIRST_PROMPTS[1]);
    expect(text(el.querySelector('.open-tab')!)).toBe('ATK-7 is open in your tab Ask about it');
    click(el, 'ask-open');
    expect(a.attach).toHaveBeenCalledWith('issue');
    // An issue out of scope is not offered here: the suggestion speaks of it.
    expect(agentScreen(ui({ selected: null, context: { issue: 'SEC-1', board: null } }), actions()).querySelector('.open-tab')).toBeNull();
    // Once something was said, the conversation is shown instead.
    expect(agentScreen(ui({ events }), actions()).querySelector('.hello')).toBeNull();
  });

  it('JA-11.1: "Keep this prompt" keeps what is typed under a name', () => {
    const a = actions();
    const el = view(ui({ drafts: { [S1]: 'Summarise {board}' }, sheet: { kind: 'keep' } }), a);
    const name = el.querySelector('[data-fid="keep-name"]') as HTMLInputElement;
    name.value = 'Board summary';
    click(el, 'keep');
    expect(a.keepPrompt).toHaveBeenCalledWith('Board summary');
    expect(text(el.querySelector('.sheet')!)).toContain('Summarise {board}');
  });

  it('JA-11.2, JA-11.3: "/" lists the kept prompts; one is filled from the chips', () => {
    const el = agentScreen(ui({ drafts: { [S1]: '/dup' } }), actions());
    expect([...el.querySelectorAll('.slash-item b')].map((b) => b.textContent)).toEqual(['Find duplicates of {issue}']);
    expect(FIRST_PROMPTS).toHaveLength(3);
    expect(fill(FIRST_PROMPTS[2]!, { issue: 'ATK-7', board: null })).toContain('duplicates of ATK-7');
  });

  it('JA-01.4: with no project in scope the composer is off', () => {
    const el = agentScreen(ui({ state: stateOf({ policy: normalise({}) }) }), actions());
    expect((el.querySelector('[data-fid="prompt"]') as HTMLTextAreaElement).disabled).toBe(true);
  });

  it('JA-03.7: what is read is added to what is held; a conversation that starts over starts over', () => {
    const held = ui({ events: events.slice(0, 2), next: 2 });
    const more = applyEvents(held, S1, { events: events.slice(2, 4), first: 0, next: 4, running: true, sessions: [] });
    expect(more.events.map((e) => e.n)).toEqual([0, 1, 2, 3]);
    expect(applyEvents(more, S1, { events: [], first: 0, next: 0, running: false, sessions: [] }).events).toEqual([]);
  });
});

describe('the frame: the chain, the places, the keyboard (JA-02.7, JA-14)', () => {
  it('JA-02.7: the header shows the chain; a link that does not answer is marked, and says what to do', () => {
    const a = actions();
    const ok = view(ui(), a);
    expect(ok.querySelector('[data-fid="chain"]')?.getAttribute('aria-label')).toBe('The chain. Jira: answers. The gate: this browser. Claude Code: connected.');
    expect([...ok.querySelectorAll('.chain-btn .chain > *')].map((x) => x.className)).toEqual(['ok', 'ok', 'me', 'ok', 'ok']);
    const signedOut = view(ui({ menu: 'chain', state: stateOf({ health: 'not_signed_in' }) }), a);
    expect([...signedOut.querySelectorAll('.chain-btn .chain > *')].map((x) => x.className)).toEqual(['bad', 'bad', 'me', 'ok', 'ok']);
    expect(text(signedOut.querySelector('.chain-pop')!)).toContain('Not signed in. Sign in to Jira in a tab, then send again.');
    const lost = view(ui({ menu: 'chain', state: stateOf({ link: { state: 'lost', reason: 'unreachable', address: '127.0.0.1:47816', name: 'work' } }) }), a);
    expect([...lost.querySelectorAll('.chain-btn .chain > *')].map((x) => x.className)).toEqual(['ok', 'ok', 'me', 'bad', 'bad']);
    expect(text(lost.querySelector('.chain-pop')!)).toContain('The bridge does not answer.');
    click(lost, 'chain-fix');
    expect(a.go).toHaveBeenCalledWith('settings');
  });

  it('JA-04.5: Access and Activity are places beside the conversation, one step in and one back', () => {
    const a = actions();
    const home = view(ui(), a);
    expect(home.className).toBe('app');
    expect(home.querySelector('[role="tab"]')).toBeNull();
    click(home, 'go-access');
    expect(a.go).toHaveBeenCalledWith('access');
    const access = view(ui({ place: 'access' }), a);
    expect(access.className).toBe('app with-place');
    expect(access.querySelector('.pane.side')?.getAttribute('data-place')).toBe('access');
    expect(text(access.querySelector('.sub h2')!)).toBe('Access');
    // The conversation stays drawn: beside the place when the page is wide.
    expect(access.querySelector('.pane.main [data-fid="prompt"]')).not.toBeNull();
    click(access, 'back');
    expect(a.go).toHaveBeenLastCalledWith('agent');
  });

  it('JA-14.1: every action is in one list with a filter, and each can be done from it', () => {
    const a = actions();
    const all = commands(ui(), a);
    for (const label of ['New conversation', 'Sprint summary', 'Switch to Plan', 'Access', 'Activity', 'Settings', 'Keep this prompt', FIRST_PROMPTS[0]!.name, 'Disconnect']) expect(all.map((c) => c.label), label).toContain(label);
    expect(matching(all, 'acc').map((c) => c.label)).toEqual(['Access']);
    expect(view(ui(), a).querySelector('.palette')).toBeNull();
    const el = view(ui({ palette: 'sprint' }), a);
    const options = [...el.querySelectorAll('.palette [role="option"]')];
    expect(options.map((o) => o.querySelector('.menuitem-label')?.textContent)).toEqual(['Sprint summary', 'Sprint summary of {board}']);
    (options[0] as HTMLElement).click();
    expect(a.palette).toHaveBeenCalledWith(null);
    expect(a.select).toHaveBeenCalledWith(S2);
    // Enter in the filter does the first; typing narrows the list.
    const input = paletteView(ui({ palette: 'activ' }), a).querySelector('[data-fid="palette-input"]') as HTMLInputElement;
    key(input, { key: 'Enter' });
    expect(a.go).toHaveBeenCalledWith('activity');
    input.value = 'x';
    input.dispatchEvent(new Event('input'));
    expect(a.palette).toHaveBeenCalledWith('x');
  });

  it('JA-14.2: no state is colour alone: every node, trace, fingerprint and control has a shape and words', () => {
    const el = view(ui({ place: 'access', menu: 'switcher' }), actions());
    for (const b of el.querySelectorAll('button')) expect((b.textContent?.trim() || b.getAttribute('aria-label') || '').length, b.outerHTML.slice(0, 120)).toBeGreaterThan(0);
    expect(el.querySelector('.fp')?.getAttribute('aria-label')).toBe('10 read, 13 ask, 0 without asking, 1 off');
    expect(text(el.querySelector('.legend')!)).toBe('10 read 13 asks 0 without asking 1 off');
    for (const group of el.querySelectorAll('[role="radiogroup"]')) expect(group.querySelector('[aria-checked="true"]'), group.getAttribute('aria-label') ?? group.getAttribute('aria-labelledby') ?? '').not.toBeNull();
    const kinds = new Set([...agentScreen(ui({ events: [{ n: 0, kind: 'call', id: 'a', tool: 'get_issue', about: 'ATK-1' }, { n: 1, kind: 'outcome', id: 'a', ok: true, note: '', code: null }, { n: 2, kind: 'call', id: 'b', tool: 'add_comment', about: 'ATK-1' }, { n: 3, kind: 'outcome', id: 'b', ok: true, note: 'approved', code: null }, { n: 4, kind: 'call', id: 'c', tool: 'get_issue', about: 'SEC-1' }, { n: 5, kind: 'outcome', id: 'c', ok: false, note: 'x', code: 'out_of_scope' }, { n: 6, kind: 'call', id: 'd', tool: 'add_comment', about: 'ATK-2' }] }), actions()).querySelectorAll('.step .node')].map((n) => n.className));
    expect([...kinds].sort()).toEqual(['node change', 'node read', 'node stop', 'node wait']);
  });
});

describe('Setup (JA-01, JA-02)', () => {
  it('JA-01.4: three stations; the next opens when the one before is done', () => {
    const a = actions();
    const first = setupScreen(ui({ state: stateOf({ jira: null, policy: normalise({}), link: { state: 'none' } }) }), a);
    expect([...first.querySelectorAll('.station')].map((x) => x.className)).toEqual(['station now', 'station later', 'station later']);
    const second = setupScreen(ui({ state: stateOf({ policy: normalise({}), link: { state: 'none' } }), lists: { projects: [{ key: 'ATK', name: 'Atlas Kit' }], boards: [], fields: [] } }), a);
    expect([...second.querySelectorAll('.station')].map((x) => x.className)).toEqual(['station done', 'station now', 'station later']);
    expect(text(second)).toContain('Claude starts Read only: ten reads, no change.');
    click(second, 'pick-ATK');
    expect(a.setPolicy.mock.calls[0]![0]).toMatchObject({ projects: ['ATK'] });
    const third = setupScreen(ui({ state: stateOf({ link: { state: 'none' } }) }), a);
    expect([...third.querySelectorAll('.station')].map((x) => x.className)).toEqual(['station done', 'station done', 'station now']);
    click(third, 'copy-command');
    expect(a.copy).toHaveBeenCalledWith('node dist-bridge/bridge.mjs');
  });

  it('JA-01.6: Setup offers the Jira of the open tab; one click takes it with the project the tab names', () => {
    const a = actions();
    const none = stateOf({ jira: null, policy: normalise({}), link: { state: 'none' } });
    const el = setupScreen(ui({ state: none, found: { base: JIRA, project: 'ATK', board: null } }), a);
    expect(text(el)).toContain('The open tab looks like a Jira: jira.example/jira');
    expect(el.querySelector('[data-fid="jira-found"]')?.textContent).toBe('Allow and use ATK');
    click(el, 'jira-found');
    expect(a.checkJira).toHaveBeenCalledWith(JIRA, { project: 'ATK', board: null });
    // Another address can still be typed.
    expect(el.querySelector('[data-fid="jira"]')).not.toBeNull();
    const board = setupScreen(ui({ state: none, found: { base: JIRA, project: null, board: 7 } }), a);
    expect(board.querySelector('[data-fid="jira-found"]')?.textContent).toBe('Allow and use the open board\'s project');
    const bare = setupScreen(ui({ state: none, found: { base: JIRA, project: null, board: null } }), a);
    expect(bare.querySelector('[data-fid="jira-found"]')?.textContent).toBe('Allow and use this Jira');
    const typed = setupScreen(ui({ state: none }), a);
    expect(typed.querySelector('[data-fid="jira-found"]')).toBeNull();
    expect(text(typed)).toContain('Open Jura on a tab of your Jira, or type its address.');
  });

  it('JA-01.8: every project Jira lists can be found by key or name, and chosen; the open tab\'s comes first', () => {
    const a = actions();
    const state = stateOf({ policy: normalise({}), link: { state: 'none' } });
    const lists = { projects: [...Array.from({ length: 130 }, (_, i) => ({ key: `A${i}`, name: `Area ${i}` })), { key: 'ZED', name: 'Zebra desk' }], boards: [{ id: 7, name: 'Zebras', project: 'ZED' }], fields: [] };
    const labels = (el: Element) => [...el.querySelectorAll('[role="option"]')].map((x) => x.getAttribute('aria-label'));

    const all = setupScreen(ui({ state, lists }), a);
    const field = all.querySelector('[data-fid="project-find"]') as HTMLInputElement;
    expect(field.getAttribute('role')).toBe('combobox');
    expect(text(all)).toContain('131 projects');
    field.value = 'zeb';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(a.query).toHaveBeenCalledWith('zeb');

    for (const query of ['zeb', 'ZED', ' desk ']) expect(labels(setupScreen(ui({ state, lists, query }), a)), query).toEqual(['ZED · Zebra desk']);
    expect(text(setupScreen(ui({ state, lists, query: 'nothing such' }), a))).toContain('No project by that key or name.');

    const found = setupScreen(ui({ state, lists, query: 'zeb' }), a);
    click(found, 'pick-ZED');
    expect(a.setPolicy.mock.calls[0]![0]).toMatchObject({ projects: ['ZED'] });
    // Enter in the field takes the first one found.
    key(found.querySelector('[data-fid="project-find"]')!, { key: 'Enter' });
    expect(a.setPolicy).toHaveBeenCalledTimes(2);

    // The open tab: a page that names the project, or a board of it.
    for (const tab of [{ project: 'ZED' }, { context: { issue: null, board: 7 } }]) {
      const el = setupScreen(ui({ state, lists, ...tab }), a);
      expect(labels(el)[0]).toBe('ZED · Zebra desk');
      expect(el.querySelector('[role="option"]')?.textContent).toContain('open in your tab');
    }
  });

  it('JA-02.1: a pasted connection code connects by itself; anything else pasted does not', () => {
    const a = actions();
    const field = setupScreen(ui({ state: stateOf({ link: { state: 'none' } }) }), a).querySelector('[data-fid="code"]') as HTMLInputElement;
    const paste = (value: string) => {
      const e = new Event('paste', { bubbles: true });
      Object.defineProperty(e, 'clipboardData', { value: { getData: () => value } });
      field.dispatchEvent(e);
    };
    paste('hello');
    expect(a.connect).not.toHaveBeenCalled();
    paste(' http://127.0.0.1:47816#0123456789abcdef0123 ');
    expect(a.connect).toHaveBeenCalledWith('http://127.0.0.1:47816#0123456789abcdef0123');
  });
});

describe('Access (JA-06)', () => {
  const open = ui({ toggled: ['group-read'] });

  it('JA-06.3: an ask-only operation cannot be set to allow; it has a lock there', () => {
    const el = accessScreen(open, actions());
    const lock = el.querySelector('[data-fid="mode-delete_issue-allow"]') as HTMLButtonElement;
    expect(lock.disabled).toBe(true);
    expect(lock.querySelector('.ic-lock')).not.toBeNull();
    expect(lock.getAttribute('aria-label')).toContain('cannot be allowed');
    expect((el.querySelector('[data-fid="mode-add_comment-allow"]') as HTMLButtonElement).disabled).toBe(false);
    expect(el.querySelector('[data-fid="mode-scope-off"]')?.hasAttribute('disabled')).toBe(true);
  });

  it('JA-06.5: setting a change to allow asks first, naming the operation and the projects', () => {
    const a = actions();
    const el = accessScreen(open, a);
    click(el, 'mode-add_comment-allow');
    expect(a.setPolicy).not.toHaveBeenCalled();
    expect(a.confirm).toHaveBeenCalledWith(expect.stringContaining('"add a comment" in ATK without asking'), 'Allow', expect.any(Function));
    click(el, 'mode-search-ask');
    expect(a.setPolicy).toHaveBeenCalledTimes(1);
  });

  it('JA-06.2: a preset is one click, and shows its fingerprint', () => {
    const a = actions();
    const el = accessScreen(ui(), a);
    click(el, 'preset-read');
    expect(a.setPolicy.mock.calls[0]?.[0].operations).toEqual(presetModes('read'));
    expect(el.querySelector('[data-fid="preset-ask"]')?.getAttribute('aria-checked')).toBe('true');
    expect(el.querySelector('[data-fid="preset-read"] .fp')?.getAttribute('aria-label')).toBe('10 read, 0 ask, 0 without asking, 14 off');
  });

  it('JA-06.8: Access says the policy in a sentence and as a fingerprint', () => {
    const state = stateOf({ policy: normalise({ projects: ['ATK'], boards: [3], operations: presetModes('comment') }) });
    const el = accessScreen(ui({ state, lists: { projects: [{ key: 'ATK', name: 'Atlas Kit' }], boards: [{ id: 3, name: 'ATK board', project: 'ATK' }], fields: [] } }), actions());
    expect(text(el.querySelector('.sum')!).replace(/ \./g, '.')).toBe('Claude reads Atlas Kit and ATK board. It may add a comment when you approve it. Everything else is off.');
    expect([...el.querySelectorAll('.sum b')].map((b) => b.textContent)).toEqual(['Atlas Kit', 'ATK board', 'add a comment']);
    expect(el.querySelector('.fp.big')?.getAttribute('aria-label')).toBe('10 read, 1 ask, 0 without asking, 13 off');
    expect([...el.querySelectorAll('.fp.big i')].filter((i) => i.className !== 'gap')).toHaveLength(24);
    // A cell's class is its own: it takes no style meant for a card or a row.
    expect(new Set([...el.querySelectorAll('.fp.big i')].map((i) => i.className))).toEqual(new Set(['is-read', 'gap', 'is-ask', 'is-off']));
  });

  it('JA-06.10: each operation\'s mode is a group of radio buttons named by the operation; the groups fold', () => {
    const a = actions();
    const el = accessScreen(ui(), a);
    const group = el.querySelector('[data-fid="mode-add_comment-ask"]')!.closest('[role="radiogroup"]')!;
    expect(el.querySelector(`#${group.getAttribute('aria-labelledby')}`)?.textContent).toBe('Add a comment');
    expect([...group.querySelectorAll('[role="radio"]')].map((r) => [r.getAttribute('aria-label'), r.getAttribute('aria-checked')])).toEqual([['Off', 'false'], ['Ask', 'true'], ['Allow', 'false']]);
    // Reads are folded at first; a group says what is in it.
    expect(el.querySelector('[data-fid="mode-search-allow"]')).toBeNull();
    expect(text(el.querySelector('[data-fid="group-read"]')!)).toBe('Read 10 · all allowed');
    expect(text(el.querySelector('[data-fid="group-change"]')!)).toBe('Change 10 · 10 ask');
    click(el, 'group-read');
    expect(a.toggle).toHaveBeenCalledWith('group-read');
    expect(accessScreen(open, a).querySelector('[data-fid="mode-search-allow"]')?.getAttribute('aria-checked')).toBe('true');
  });

  it('JA-06.1: projects, boards and fields are added from what Jira lists, with a filter', () => {
    const lists = { projects: ['ATK', 'OPS', 'WEB', 'HR', 'FIN', 'LAW', 'OPX', 'DOC'].map((k) => ({ key: k, name: `${k} project` })), boards: [], fields: [] };
    const a = actions();
    click(accessScreen(ui({ lists }), a), 'add-projects');
    expect(a.menu).toHaveBeenCalledWith('add-projects');
    const el = accessScreen(ui({ lists, menu: 'add-projects', query: 'op' }), a);
    expect([...el.querySelectorAll('[data-menu="add-projects"] [role="option"]')].map(text)).toEqual(['OPS OPS project', 'OPX OPX project']);
    click(el, 'add-projects-OPS');
    expect(a.setPolicy.mock.calls[0]![0]).toMatchObject({ projects: ['ATK', 'OPS'] });
    click(el, 'remove-projects-ATK');
    expect(a.setPolicy.mock.calls[1]![0]).toMatchObject({ projects: [] });
    click(el, 'all-projects');
    expect(a.confirm).toHaveBeenCalledWith(expect.stringContaining('every project you can read'), 'Allow all projects', expect.any(Function));
  });

  it('JA-06.7: the limits are two sentences with a number in each', () => {
    const a = actions();
    const el = accessScreen(ui(), a);
    expect(text(el.querySelector('.limit')!)).toBe('After changes in one turn, every further one asks.');
    const writes = el.querySelector('[data-fid="writes"]') as HTMLInputElement;
    expect(writes.value).toBe('20');
    writes.value = '5';
    writes.dispatchEvent(new Event('change'));
    expect(a.setPolicy.mock.calls[0]![0]).toMatchObject({ writesPerTurn: 5 });
  });
});

describe('Activity (JA-07)', () => {
  const at = (minute: number) => `2026-12-14T09:${String(minute).padStart(2, '0')}:00Z`;
  const log = [
    line({ at: at(0), session: S1, tool: 'search', keys: ['ATK-1', 'ATK-2'], by: 'policy', outcome: 'done' }),
    line({ at: at(1), session: S1, tool: 'get_issue', keys: ['ATK-1'], by: 'policy', outcome: 'done' }),
    line({ at: at(2), session: S1, tool: 'get_issue', keys: ['ATK-2'], by: 'policy', outcome: 'done' }),
    line({ at: at(3), session: S1, tool: 'get_issue', keys: ['SEC-1'], by: 'gate', outcome: 'refused', error: 'out_of_scope' }),
    line({ at: at(4), session: S1, tool: 'edit_issue', keys: ['ATK-2'], fields: ['components'], by: 'you', outcome: 'done' }),
    line({ at: at(5), session: '33333333-3333-4333-8333-333333333333', tool: 'add_comment', keys: ['ATK-9'], by: 'you', outcome: 'denied', error: 'denied' }),
  ];

  it('JA-07.4: a ledger of lines with no text, newest first, by conversation; filters, a key to find, export', () => {
    const a = actions();
    const el = activityScreen(ui({ log }), a);
    const lines = [...el.querySelectorAll('.led')].map(text);
    expect(lines).toEqual([
      expect.stringMatching(/^\d\d:\d\d Add a comment ATK-9 you denied$/),
      expect.stringMatching(/^\d\d:\d\d Edit an issue's fields ATK-2 components you approved$/),
      expect.stringMatching(/^\d\d:\d\d Read an issue SEC-1 stopped at Scope$/),
      expect.stringMatching(/^\d\d:\d\d Read an issue × 2 allowed$/),
      expect.stringMatching(/^\d\d:\d\d Search issues ATK-1 ATK-2 allowed$/),
    ]);
    expect([...el.querySelectorAll('.turn')].map((t) => t.textContent)).toEqual(['A conversation since closed', 'Triage bugs']);
    expect(text(el.querySelector('.day')!)).toMatch(/6 calls · 1 change$/);
    click(el, 'filter-changes');
    expect(a.logFilter).toHaveBeenCalledWith('changes');
    expect(activityScreen(ui({ log, logFilter: 'changes' }), a).querySelectorAll('.led')).toHaveLength(1);
    expect(activityScreen(ui({ log, logFilter: 'refused' }), a).querySelectorAll('.led')).toHaveLength(2);
    expect([...activityScreen(ui({ log, logKey: 'sec' }), a).querySelectorAll('.led code')].map((c) => c.textContent)).toEqual(['SEC-1']);
    const field = el.querySelector('[data-fid="log-key"]') as HTMLInputElement;
    field.value = 'ATK-2';
    field.dispatchEvent(new Event('input'));
    expect(a.logKey).toHaveBeenCalledWith('ATK-2');
    const menu = view(ui({ place: 'activity', log, menu: 'place-more' }), a).querySelector('[data-menu="place-more"]')!;
    (menu.querySelector('[role="menuitem"]') as HTMLElement).click();
    expect(a.exportLog).toHaveBeenCalled();
  });

  it('JA-05.10, JA-07.1: a line opens to its passage through the gate, and who decided', () => {
    const a = actions();
    const closed = activityScreen(ui({ log }), a);
    const stopped = [...closed.querySelectorAll('.led')].find((l) => text(l).includes('SEC-1')) as HTMLElement;
    stopped.click();
    const id = stopped.dataset.fid!;
    expect(a.toggle).toHaveBeenCalledWith(id);
    const el = activityScreen(ui({ log, toggled: [id] }), a);
    expect([...el.querySelectorAll('.passage div')].map((d) => [d.textContent, d.className])).toEqual([['Catalogue', ''], ['Policy', ''], ['Scope', 'at'], ['Approval', 'un'], ['Guard', 'un'], ['Jira', 'un']]);
    expect(text(el.querySelector('.open-line')!)).toContain('Outside the projects and boards you allow. Nothing was passed to Claude. The gate decided.');
    const denied = [...closed.querySelectorAll('.led')].find((l) => text(l).includes('ATK-9')) as HTMLElement;
    const open = activityScreen(ui({ log, toggled: [denied.dataset.fid!] }), a);
    expect(open.querySelector('.passage .at')?.textContent).toBe('Approval');
    expect(text(open.querySelector('.open-line')!)).toContain('You denied it. You decided.');
  });
});

describe('the open tab suggests what to add (JA-10)', () => {
  const lists = {
    projects: [
      { key: 'ATK', name: 'Atlas Kit' },
      { key: 'OPS', name: 'Operations' },
    ],
    boards: [
      { id: 3, name: 'ATK board', project: 'ATK' },
      { id: 7, name: 'Ops kanban', project: 'OPS' },
    ],
    fields: [],
  };
  it('JA-10.3: an open board that is not in scope is suggested by name; only the click adds it', () => {
    const a = actions();
    const el = agentScreen(ui({ lists, context: { issue: null, board: 3 } }), a);
    const card = el.querySelector('.suggest')!;
    expect(text(card)).toContain('ATK board');
    expect(text(card)).toContain('is open in your tab');
    expect(a.setPolicy).not.toHaveBeenCalled();
    click(el, 'suggest-add');
    expect(a.setPolicy).toHaveBeenCalledTimes(1);
    expect(a.setPolicy.mock.calls[0]![0]).toMatchObject({ boards: [3], projects: ['ATK'] });
  });

  it('JA-10.3: nothing is suggested for a board in scope, one Jira does not list, or before the lists are read', () => {
    const inScope = stateOf({ policy: normalise({ projects: ['ATK'], boards: [3], operations: presetModes('ask') }) });
    expect(agentScreen(ui({ lists, state: inScope, context: { issue: null, board: 3 } }), actions()).querySelector('.suggest')).toBeNull();
    expect(agentScreen(ui({ lists, context: { issue: null, board: 404 } }), actions()).querySelector('.suggest')).toBeNull();
    expect(agentScreen(ui({ lists: null, context: { issue: null, board: 3 } }), actions()).querySelector('.suggest')).toBeNull();
  });

  it('JA-10.4: a board of a project out of scope says so, and offers both or the board only', () => {
    const a = actions();
    const el = agentScreen(ui({ lists, context: { issue: null, board: 7 } }), a);
    expect(text(el.querySelector('.suggest')!)).toContain('OPS');
    click(el, 'suggest-add-both');
    expect(a.setPolicy.mock.calls[0]![0]).toMatchObject({ boards: [7], projects: ['ATK', 'OPS'] });
    click(el, 'suggest-add');
    expect(a.setPolicy.mock.calls[1]![0]).toMatchObject({ boards: [7], projects: ['ATK'] });
  });

  it('JA-10.5: an open issue of a project out of scope suggests the project', () => {
    const a = actions();
    const el = agentScreen(ui({ lists, context: { issue: 'OPS-12', board: null } }), a);
    expect(text(el.querySelector('.suggest')!)).toContain('Operations');
    click(el, 'suggest-add');
    expect(a.setPolicy.mock.calls[0]![0]).toMatchObject({ projects: ['ATK', 'OPS'], boards: [] });
  });

  it('JA-10.6: Not now keeps it away; Access still offers the board, and Settings brings the suggestions back', () => {
    const a = actions();
    const el = agentScreen(ui({ lists, context: { issue: null, board: 3 } }), a);
    click(el, 'suggest-not-now');
    expect(a.settings).toHaveBeenCalledWith({ theme: 'system', viaTab: false, quiet: ['board:3'] });

    const quiet = stateOf({ settings: { theme: 'system', viaTab: false, quiet: ['board:3'] } });
    expect(agentScreen(ui({ lists, state: quiet, context: { issue: null, board: 3 } }), actions()).querySelector('.suggest')).toBeNull();

    const b = actions();
    const access = accessScreen(ui({ lists, state: quiet, context: { issue: null, board: 3 } }), b);
    expect(text(access.querySelector('[data-fid="offer-board-3"]')!)).toContain('ATK board');
    click(access, 'offer-board-3');
    expect(b.setPolicy.mock.calls[0]![0]).toMatchObject({ boards: [3] });

    const c = actions();
    click(settingsScreen(ui({ state: quiet }), c), 'suggest-again');
    expect(c.settings).toHaveBeenCalledWith({ theme: 'system', viaTab: false, quiet: [] });
  });
});
