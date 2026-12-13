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
    prompts: FIRST_PROMPTS,
    settings: { theme: 'system', viaTab: false, quiet: [] },
    ...patch,
  };
}
const ui = (patch: Partial<UiState> = {}): UiState => ({ ...INITIAL, state: stateOf(), selected: S1, now: Date.parse('2026-12-14T09:00:00Z'), ...patch });
type Spies = { [K in keyof Actions]: Actions[K] & ReturnType<typeof vi.fn> };
const actions = (): Spies => new Proxy({} as Record<string, ReturnType<typeof vi.fn>>, { get: (t, k: string) => (t[k] ??= vi.fn()) }) as unknown as Spies;
const pendingOf = (patch: Partial<PendingView> = {}): PendingView => ({ id: 'c1', session: S1, tool: 'edit_issue', words: "Edit an issue's fields", preview: { title: "Edit an issue's fields", issue: { key: 'ATK-2', summary: 'Crash on save' }, lines: [{ label: 'Components', before: 'none', after: 'Authentication' }], text: null, request: null }, expires: '2026-12-14T09:10:00Z', reason: 'ask', askOnly: false, ...patch });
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

describe('the Agent tab (JA-05.7, JA-08)', () => {
  const events: BridgeEvent[] = [
    { n: 0, kind: 'prompt', text: 'Give the bugs a component' },
    { n: 1, kind: 'call', id: 'r1', tool: 'get_issue', about: 'ATK-1' },
    { n: 2, kind: 'outcome', id: 'r1', ok: true, note: '' },
    { n: 3, kind: 'call', id: 'r2', tool: 'get_issue', about: 'ATK-2' },
    { n: 4, kind: 'outcome', id: 'r2', ok: true, note: '' },
    { n: 5, kind: 'call', id: 'r3', tool: 'get_issue', about: 'ATK-3' },
    { n: 6, kind: 'outcome', id: 'r3', ok: true, note: '' },
    { n: 7, kind: 'call', id: 'r4', tool: 'get_issue', about: 'SEC-1' },
    { n: 8, kind: 'outcome', id: 'r4', ok: false, note: 'not allowed: outside the scope' },
    { n: 9, kind: 'text', text: 'ATK-2 needs **Authentication**.' },
    { n: 10, kind: 'call', id: 'c1', tool: 'edit_issue', about: 'ATK-2' },
  ];

  it('JA-05.7: each call is a row with how it ended; ended calls of one operation in a row fold', () => {
    const el = agentScreen(ui({ events }), actions());
    expect(el.querySelector('details.calls summary')?.textContent).toContain('3 calls');
    const refused = el.querySelector('[data-call="r4"]');
    expect(text(refused!)).toBe('Read an issue SEC-1 not allowed: outside the scope');
    expect(el.querySelector('[data-call="c1"]')?.className).toContain('waiting');
  });

  it('JA-08.1, JA-08.2: a change that waits has its card where the call is, with each field before and after', () => {
    const el = agentScreen(ui({ events, state: stateOf({ pending: [pendingOf()] }) }), actions());
    const card = el.querySelector('[data-approval="c1"]')!;
    expect(card.previousElementSibling?.getAttribute('data-call')).toBe('c1');
    expect(text(card)).toContain('Needs your approval');
    expect(text(card)).toContain('ATK-2 Crash on save');
    expect(text(card.querySelector('.changes')!)).toBe('Components none → Authentication');
    expect(text(el)).toContain('Waiting for you');
  });

  it('JA-08.3: approve sends only the call\'s id', () => {
    const a = actions();
    const el = agentScreen(ui({ events, state: stateOf({ pending: [pendingOf()] }) }), a);
    (el.querySelector('[data-fid="approve-c1"]') as HTMLButtonElement).click();
    expect(a.approve).toHaveBeenCalledWith('c1');
  });

  it('JA-08.4: approve all for calls alike; neither "all" nor "don\'t ask again" for an ask-only operation', () => {
    const two = [pendingOf(), pendingOf({ id: 'c2' })];
    const el = agentScreen(ui({ events, state: stateOf({ pending: two }) }), actions());
    expect(el.querySelector('[data-fid="approve-all-c1"]')?.textContent).toBe('Approve all 2');
    expect(el.querySelector('[data-fid="trust-c1"]')).not.toBeNull();
    const askOnly = agentScreen(ui({ state: stateOf({ pending: [pendingOf({ id: 'd1', tool: 'delete_issue', askOnly: true }), pendingOf({ id: 'd2', tool: 'delete_issue', askOnly: true })] }) }), actions());
    expect(askOnly.querySelector('[data-fid^="approve-all"], [data-fid^="trust"]')).toBeNull();
  });

  it('JA-08.5: an approval in its last minute counts down', () => {
    const el = agentScreen(ui({ events, state: stateOf({ pending: [pendingOf({ expires: '2026-12-14T09:00:45Z' })] }) }), actions());
    expect(el.querySelector('.expires')?.textContent).toBe('Expires in 0:45');
  });

  it('JA-08.1: approvals in another conversation are said, and the Agent tab counts them', () => {
    const state = stateOf({ pending: [pendingOf({ session: S2 })] });
    const el = view(ui({ state }), actions());
    expect(el.querySelector('.banner')?.textContent).toContain('1 approval waits in another conversation');
    expect(el.querySelector('.tab .badge')?.textContent).toBe('1');
  });

  it('JA-04.2: the switcher lists the conversations, with the one waiting for you said', () => {
    const el = agentScreen(ui({ state: stateOf({ pending: [pendingOf({ session: S2 })] }) }), actions());
    expect([...el.querySelectorAll('select[aria-label="Conversation"] option')].map((o) => o.textContent)).toEqual(['Triage bugs · working', 'Sprint summary · waiting for you']);
  });

  it('JA-09.1: the bar shows the mode; a new conversation is in Plan', () => {
    expect(agentScreen(ui(), actions()).querySelector('[data-fid="mode-act"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(agentScreen(ui({ selected: null }), actions()).querySelector('[data-fid="mode-plan"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('JA-10.1: the issue of the open tab is offered as a chip', () => {
    const a = actions();
    const el = agentScreen(ui({ context: { issue: 'ATK-7', board: null } }), a);
    const chip = el.querySelector('[data-fid="attach-issue"]') as HTMLButtonElement;
    expect(chip.textContent).toBe('This issue ATK-7');
    chip.click();
    expect(a.attach).toHaveBeenCalledWith('issue');
  });

  it('JA-11.1: "Keep this prompt" keeps what is typed under a name', () => {
    const a = actions();
    const el = view(ui({ drafts: { [S1]: 'Summarise {board}' }, sheet: { kind: 'keep' } }), a);
    const name = el.querySelector('[data-fid="keep-name"]') as HTMLInputElement;
    name.value = 'Board summary';
    (el.querySelector('[data-fid="keep"]') as HTMLButtonElement).click();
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

describe('Access (JA-06)', () => {
  it('JA-06.3: an ask-only operation cannot be set to allow', () => {
    const el = accessScreen(ui(), actions());
    expect((el.querySelector('[data-fid="mode-delete_issue-allow"]') as HTMLButtonElement).disabled).toBe(true);
    expect((el.querySelector('[data-fid="mode-add_comment-allow"]') as HTMLButtonElement).disabled).toBe(false);
    expect(el.querySelector('[data-fid="mode-scope-off"]')?.hasAttribute('disabled')).toBe(true);
  });

  it('JA-06.5: setting a change to allow asks first, naming the operation and the projects', () => {
    const a = actions();
    const el = accessScreen(ui(), a);
    (el.querySelector('[data-fid="mode-add_comment-allow"]') as HTMLButtonElement).click();
    expect(a.setPolicy).not.toHaveBeenCalled();
    expect(a.confirm).toHaveBeenCalledWith(expect.stringContaining('"add a comment" in ATK without asking'), 'Allow', expect.any(Function));
    (el.querySelector('[data-fid="mode-search-ask"]') as HTMLButtonElement).click();
    expect(a.setPolicy).toHaveBeenCalledTimes(1);
  });

  it('JA-06.2: a preset is one click', () => {
    const a = actions();
    (accessScreen(ui(), a).querySelector('[data-fid="preset-read"]') as HTMLButtonElement).click();
    expect(a.setPolicy.mock.calls[0]?.[0].operations).toEqual(presetModes('read'));
  });
});

describe('Activity (JA-07)', () => {
  it('JA-07.4: lines with no text, filters and export', () => {
    const log = [line({ at: '2026-12-14T09:00:00Z', session: S1, tool: 'edit_issue', keys: ['ATK-2'], fields: ['components'], by: 'you', outcome: 'done' }), line({ at: '2026-12-14T09:01:00Z', session: S1, tool: 'get_issue', keys: ['SEC-1'], by: 'gate', outcome: 'refused', error: 'out_of_scope' })];
    const a = actions();
    const el = activityScreen(ui({ log }), a);
    const lines = [...el.querySelectorAll('.line')].map(text);
    expect(lines[0]).toContain('Read an issue SEC-1');
    expect(lines[0]).toContain('refused: out of scope');
    expect(lines[1]).toContain("Edit an issue's fields ATK-2 components");
    expect(lines[1]).toContain('approved by you');
    (el.querySelector('[data-fid="filter-changes"]') as HTMLButtonElement).click();
    expect(a.logFilter).toHaveBeenCalledWith('changes');
    expect(activityScreen(ui({ log, logFilter: 'changes' }), a).querySelectorAll('.line')).toHaveLength(1);
    (el.querySelector('[data-fid="export"]') as HTMLButtonElement).click();
    expect(a.exportLog).toHaveBeenCalled();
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
  const click = (el: Element, fid: string) => (el.querySelector(`[data-fid="${fid}"]`) as HTMLElement).click();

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
