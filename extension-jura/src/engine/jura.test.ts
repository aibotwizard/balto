// The service worker's handlers, end to end: a fake Chrome, the real bridge on a socket with the
// stand-in for Claude Code as a process, and the Jira in memory.
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FAKE_CLAUDE, JIRA, fakeChrome, jiraFetch, world } from '../../test/harness';
import { startBridge, type Bridge } from '../bridge/bridge';
import { createRun } from '../bridge/run';
import { presetModes, type Policy } from '../policy/policy';
import type { BridgeEvent, Events } from '../shared/protocol';
import { createJura, type Answer, type JuraMessage, type Link, type PendingView, type State } from './jura';
import type { LogLine } from './log';
import { fromOwnPage } from './sender';

let bridge: Bridge | null = null;
afterEach(async () => {
  await bridge?.close();
  bridge = null;
});

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String((n += 1)).padStart(12, '0')}`;

async function setup(o: { policy?: Partial<Policy>; clock?: { t: number } } = {}) {
  const w = world();
  const chrome = fakeChrome();
  bridge = await startBridge({ port: 0, cwd: realpathSync(mkdtempSync(join(tmpdir(), 'jura-work-'))), run: createRun({ candidates: () => [FAKE_CLAUDE], env: process.env }), random: () => `r${newId().replace(/-/g, '')}xxxxxxxxxxxx`, newId });
  let line: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = line.then(work, work);
    line = next.catch(() => undefined);
    return next;
  };
  const jura = createJura({ chrome, fetch: jiraFetch(w.model), now: () => new Date(o.clock?.t ?? Date.now()), serial });
  const send = (m: JuraMessage) => jura.handle(m);
  const data = async <T>(m: JuraMessage): Promise<T> => {
    const r = await send(m);
    if (!r.ok) throw new Error(`${m.type}: ${r.error} ${r.say ?? ''}`);
    return r.data as T;
  };
  await data({ type: 'jura:jira:check', base: JIRA });
  const state = await data<State>({ type: 'jura:state' });
  await data({ type: 'jura:policy:set', policy: { ...state.policy, projects: ['ATK'], ...o.policy } });
  await data({ type: 'jura:connect', code: bridge.code });
  return { ...w, chrome, send, data };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** The side panel's pump, while `until` is not true; then the events of the conversation. */
async function drive(s: Setup, session: string, until: (events: BridgeEvent[], pending: PendingView[]) => boolean): Promise<{ events: BridgeEvent[]; pending: PendingView[] }> {
  let events: BridgeEvent[] = [];
  let pending: PendingView[] = [];
  let done = false;
  const pump = (async () => {
    while (!done) {
      const r = await s.send({ type: 'jura:pump' });
      if (r.ok) pending = (r.data as { pending: PendingView[] }).pending;
    }
  })();
  for (const end = Date.now() + 30_000; Date.now() < end && !until(events, pending); ) {
    const e = await s.data<Events>({ type: 'jura:events', session, from: 0, wait: false });
    events = e.events;
    pending = (await s.data<State>({ type: 'jura:state' })).pending;
    if (!until(events, pending)) await new Promise((r) => setTimeout(r, 25));
  }
  done = true;
  void pump;
  return { events, pending };
}
const ended = (events: BridgeEvent[]) => events.some((e) => e.kind === 'done');
const said = (events: BridgeEvent[]) => events.filter((e): e is Extract<BridgeEvent, { kind: 'text' }> => e.kind === 'text').map((e) => e.text).join('');
const prompt = async (s: Setup, text: string, mode: 'plan' | 'act' = 'act', session: string | null = null) => (await s.data<{ session: string }>({ type: 'jura:prompt', session, text, mode })).session;

describe('setup (JA-01, JA-02)', () => {
  it('JA-01.2, JA-01.3: Jira is asked who you are, only after Chrome allowed its address', async () => {
    const w = world();
    const jura = createJura({ chrome: fakeChrome({ allowed: [] }), fetch: jiraFetch(w.model), now: () => new Date(), serial: (f) => f() });
    expect(await jura.handle({ type: 'jura:jira:check', base: JIRA })).toMatchObject({ ok: false, error: 'not_allowed' });
    expect(w.model.requests).toHaveLength(0);
    const ok = createJura({ chrome: fakeChrome(), fetch: jiraFetch(w.model), now: () => new Date(), serial: (f) => f() });
    expect(await ok.handle({ type: 'jura:jira:check', base: `${JIRA}/` })).toMatchObject({ ok: true, data: { jira: { base: JIRA, user: { name: 'teo', displayName: 'Teo Eter' } } } });
    w.model.signedInAs = null;
    expect(await ok.handle({ type: 'jura:jira:check', base: JIRA })).toMatchObject({ ok: false, error: 'not_signed_in', say: 'Sign in to Jira in a tab, then check again.' });
  });

  it('JA-06.2: with nothing stored, the policy is Read only', async () => {
    const jura = createJura({ chrome: fakeChrome(), fetch: jiraFetch(world().model), now: () => new Date(), serial: (f) => f() });
    const state = ((await jura.handle({ type: 'jura:state' })) as Extract<Answer, { ok: true }>).data as State;
    expect(state.policy.operations).toEqual(presetModes('read'));
  });

  it('JA-11.1, JA-11.3: kept prompts are stored in this browser; the first three are there until changed', async () => {
    const chrome = fakeChrome();
    const jura = createJura({ chrome, fetch: jiraFetch(world().model), now: () => new Date(), serial: (f) => f() });
    const first = ((await jura.handle({ type: 'jura:state' })) as Extract<Answer, { ok: true }>).data as State;
    expect(first.prompts.map((p) => p.id)).toEqual(['triage', 'sprint', 'duplicates']);
    await jura.handle({ type: 'jura:prompts:set', prompts: [...first.prompts.slice(1), { id: 'mine', name: 'Mine', text: 'Do {issue}' }, { id: 1, name: 'bad' }] });
    const after = ((await jura.handle({ type: 'jura:state' })) as Extract<Answer, { ok: true }>).data as State;
    expect(after.prompts.map((p) => p.id)).toEqual(['sprint', 'duplicates', 'mine']);
    expect(chrome.data.local.prompts).toHaveLength(3);
  });

  it('JA-01.4: the projects are those Jira lists; with none chosen, nothing is sent', async () => {
    const w = world();
    const jura = createJura({ chrome: fakeChrome(), fetch: jiraFetch(w.model), now: () => new Date(), serial: (f) => f() });
    const checked = (await jura.handle({ type: 'jura:jira:check', base: JIRA })) as Extract<Answer, { ok: true }>;
    expect((checked.data as { projects: { key: string }[] }).projects.map((p) => p.key)).toEqual(['ATK', 'SEC']);
    const lists = (await jura.handle({ type: 'jura:jira:lists' })) as Extract<Answer, { ok: true }>;
    expect((lists.data as { boards: unknown[]; fields: { id: string }[] }).fields.map((f) => f.id)).toContain('customfield_10100');
    const state = (await jura.handle({ type: 'jura:state' })) as Extract<Answer, { ok: true }>;
    expect((state.data as State).policy.projects).toEqual([]);
    expect(await jura.handle({ type: 'jura:prompt', session: null, text: 'hi', mode: 'plan' })).toMatchObject({ ok: false });
  });

  it('JA-01.6: before Jira is set up the open tab says where a Jira is; after, which project it shows', async () => {
    const chrome = fakeChrome({ tabUrl: `${JIRA}/browse/ATK-1` });
    const jura = createJura({ chrome, fetch: jiraFetch(world().model), now: () => new Date(), serial: (f) => f() });
    expect(await jura.handle({ type: 'jura:context' })).toEqual({ ok: true, data: { issue: null, board: null, project: null, found: { base: JIRA, project: 'ATK', board: null } } });
    chrome.tabUrl = 'https://example.com/pricing';
    expect(await jura.handle({ type: 'jura:context' })).toEqual({ ok: true, data: { issue: null, board: null, project: null, found: null } });
    chrome.tabUrl = undefined;
    expect(await jura.handle({ type: 'jura:context' })).toMatchObject({ ok: true, data: { found: null } });
    await jura.handle({ type: 'jura:jira:check', base: JIRA });
    chrome.tabUrl = `${JIRA}/projects/SEC/summary`;
    expect(await jura.handle({ type: 'jura:context' })).toEqual({ ok: true, data: { issue: null, board: null, project: 'SEC', found: null } });
    chrome.tabUrl = `${JIRA}/browse/ATK-1`;
    expect(await jura.handle({ type: 'jura:context' })).toEqual({ ok: true, data: { issue: 'ATK-1', board: null, project: 'ATK', found: null } });
  });

  it('JA-01.7: the check takes the project the tab named, or its board\'s, only when Jira lists it and none is chosen', async () => {
    const fresh = () => {
      const w = world();
      const jura = createJura({ chrome: fakeChrome(), fetch: jiraFetch(w.model), now: () => new Date(), serial: (f) => f() });
      const projects = async () => (((await jura.handle({ type: 'jura:state' })) as Extract<Answer, { ok: true }>).data as State).policy.projects;
      return { ...w, jura, projects };
    };
    const named = fresh();
    expect(await named.jura.handle({ type: 'jura:jira:check', base: JIRA, project: 'ATK' })).toMatchObject({ ok: true, data: { project: 'ATK' } });
    expect(await named.projects()).toEqual(['ATK']);
    // One is chosen: a later check leaves it.
    expect(await named.jura.handle({ type: 'jura:jira:check', base: JIRA, project: 'SEC' })).toMatchObject({ ok: true, data: { project: null } });
    expect(await named.projects()).toEqual(['ATK']);

    const unknown = fresh();
    expect(await unknown.jura.handle({ type: 'jura:jira:check', base: JIRA, project: 'NOPE' })).toMatchObject({ ok: true, data: { project: null } });
    expect(await unknown.jura.handle({ type: 'jura:jira:check', base: JIRA, project: 'all' })).toMatchObject({ ok: true, data: { project: null } });
    expect(await unknown.projects()).toEqual([]);

    const board = fresh();
    expect(await board.jura.handle({ type: 'jura:jira:check', base: JIRA, board: board.boards.secBoard })).toMatchObject({ ok: true, data: { project: 'SEC' } });
    expect(await board.projects()).toEqual(['SEC']);
    const state = ((await board.jura.handle({ type: 'jura:state' })) as Extract<Answer, { ok: true }>).data as State;
    expect(state.policy.boards).toEqual([]);

    const noBoard = fresh();
    expect(await noBoard.jura.handle({ type: 'jura:jira:check', base: JIRA, board: 404 })).toMatchObject({ ok: true, data: { project: null } });
    expect(await noBoard.projects()).toEqual([]);
  });

  it('JA-01.5: another address forgets the scope and the log', async () => {
    const s = await setup({ policy: { boards: [1], fields: ['customfield_10100'] } });
    const session = await prompt(s, 'CALL get_issue {"key":"ATK-1"}');
    await drive(s, session, ended);
    expect((await s.data<{ lines: LogLine[] }>({ type: 'jura:log' })).lines.length).toBeGreaterThan(0);
    await s.data({ type: 'jura:jira:forget' });
    const state = await s.data<State>({ type: 'jura:state' });
    expect(state.jira).toBeNull();
    expect(state.policy).toMatchObject({ projects: [], boards: [], fields: [] });
    expect((await s.data<{ lines: LogLine[] }>({ type: 'jura:log' })).lines).toEqual([]);
  });

  it('JA-10.6: what you turned down is kept in this browser, made safe, and forgotten with the address', async () => {
    const { data } = await setup();
    await data({ type: 'jura:jira:check', base: JIRA });
    expect((await data<State>({ type: 'jura:state' })).settings.quiet).toEqual([]);
    await data({ type: 'jura:settings:set', settings: { theme: 'dark', viaTab: false, quiet: ['board:3', 'project:OPS', 'board:<3>', 5] } });
    expect((await data<State>({ type: 'jura:state' })).settings).toEqual({ theme: 'dark', viaTab: false, quiet: ['board:3', 'project:OPS'] });
    await data({ type: 'jura:jira:forget' });
    expect((await data<State>({ type: 'jura:state' })).settings).toEqual({ theme: 'dark', viaTab: false, quiet: [] });
  });

  it('JA-02.1, JA-02.4, JA-02.5: connect takes a code of this computer that answers as the bridge; disconnect forgets it', async () => {
    const s = await setup();
    expect(await s.send({ type: 'jura:connect', code: 'https://evil.example#abc' })).toMatchObject({ ok: false, error: 'not_a_code' });
    expect(await s.send({ type: 'jura:connect', code: `http://127.0.0.1:1#${'x'.repeat(43)}` })).toMatchObject({ ok: false, error: 'unreachable' });
    expect((await s.data<State>({ type: 'jura:state' })).link).toMatchObject({ state: 'connected', name: expect.stringMatching(/^jura-work-/) });
    await s.data({ type: 'jura:disconnect' });
    expect((await s.data<State>({ type: 'jura:state' })).link).toEqual({ state: 'none' } satisfies Link);
    expect(s.chrome.data.local.link).toBeNull();
  });

  it('JA-06.4, JA-08.6: the service worker answers the extension\'s own pages only', () => {
    expect(fromOwnPage({ id: 'abc', url: 'chrome-extension://abc/ui/app.html' }, 'abc')).toBe(true);
    expect(fromOwnPage({ id: 'abc', url: 'https://jira.example/browse/ATK-1' }, 'abc')).toBe(false);
    expect(fromOwnPage({ id: 'other', url: 'chrome-extension://other/x.html' }, 'abc')).toBe(false);
    expect(fromOwnPage({ url: 'chrome-extension://abc/ui/app.html' }, 'abc')).toBe(false);
  });
});

describe('a turn through the gate (JA-03, JA-05, JA-08, JA-09)', () => {
  it('JA-05.1, JA-05.7, JA-07.1: Claude is offered the tools not off, reads in scope, and every call is a row and a log line', async () => {
    const s = await setup();
    const session = await prompt(s, 'TOOLS\nCALL get_issue {"key":"ATK-1"}\nCALL get_issue {"key":"SEC-1"}');
    const { events } = await drive(s, session, ended);
    expect(said(events)).toContain('Tools: scope, search, get_issue');
    expect(said(events)).not.toContain('add_comment');
    expect(said(events)).toContain('Login fails on SSO redirect');
    expect(said(events)).toContain('get_issue refused: Refused (out_of_scope)');
    expect(said(events)).not.toContain('vault');
    const calls = events.filter((e) => e.kind === 'call' || e.kind === 'outcome');
    expect(calls).toEqual([
      expect.objectContaining({ kind: 'call', tool: 'get_issue', about: 'ATK-1' }),
      expect.objectContaining({ kind: 'outcome', ok: true, note: '' }),
      expect.objectContaining({ kind: 'call', tool: 'get_issue', about: 'SEC-1' }),
      expect.objectContaining({ kind: 'outcome', ok: false, note: 'not allowed: outside the scope' }),
    ]);
    const log = (await s.data<{ lines: LogLine[] }>({ type: 'jura:log' })).lines;
    expect(log.map((l) => [l.tool, l.keys, l.outcome, l.error])).toEqual([['get_issue', ['ATK-1'], 'done', null], ['get_issue', ['SEC-1'], 'refused', 'out_of_scope']]);
  });

  it('JA-05.10, JA-03.8: an outcome carries the refusal\'s code; a prompt, a call and the end of a turn say when', async () => {
    const s = await setup();
    const session = await prompt(s, 'CALL get_issue {"key":"ATK-1"}\nCALL get_issue {"key":"SEC-1"}');
    const { events } = await drive(s, session, ended);
    const outcomes = events.filter((e): e is Extract<BridgeEvent, { kind: 'outcome' }> => e.kind === 'outcome');
    expect(outcomes.map((o) => o.code)).toEqual([null, 'out_of_scope']);
    for (const e of events) if (e.kind === 'prompt' || e.kind === 'call' || e.kind === 'done') expect(e.at, e.kind).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(events.find((e) => e.kind === 'text')).not.toHaveProperty('at');
  });

  it('JA-02.7: the state says how Jira last answered', async () => {
    const s = await setup();
    expect((await s.data<State>({ type: 'jura:state' })).health).toBe('ok');
    s.model.signedInAs = null;
    const session = await prompt(s, 'CALL get_issue {"key":"ATK-1"}');
    await drive(s, session, ended);
    expect((await s.data<State>({ type: 'jura:state' })).health).toBe('not_signed_in');
    // A refusal by the gate says nothing about Jira; an answer of Jira's does.
    s.model.signedInAs = 'teo';
    const other = await prompt(s, 'CALL get_issue {"key":"ATK-1"}');
    await drive(s, other, ended);
    expect((await s.data<State>({ type: 'jura:state' })).health).toBe('ok');
  });

  it('JA-08.1, JA-08.3: a change that asks waits with its card; approved, the stored request is made and Claude goes on', async () => {
    const s = await setup({ policy: { operations: presetModes('comment') } });
    const session = await prompt(s, 'CALL add_comment {"key":"ATK-1","body":"Fixed in 2.3"}');
    const { pending } = await drive(s, session, (_e, p) => p.length > 0);
    expect(pending).toEqual([expect.objectContaining({ tool: 'add_comment', words: 'Add a comment', askOnly: false, reason: 'ask' })]);
    // JA-08.10: when the card appeared, for the time it has left.
    expect(new Date(pending[0]!.expires).getTime() - new Date(pending[0]!.at).getTime()).toBe(10 * 60_000);
    expect(pending[0]).not.toHaveProperty('args');
    expect(pending[0]?.preview?.text?.value).toBe('Fixed in 2.3');
    expect(s.model.comments('ATK-1')).toHaveLength(1);
    await s.data({ type: 'jura:approve', id: pending[0]!.id });
    const { events } = await drive(s, session, ended);
    expect(s.model.comments('ATK-1').at(-1)?.body).toBe('Fixed in 2.3');
    expect(events.find((e) => e.kind === 'outcome')).toMatchObject({ ok: true, note: 'approved' });
    const log = (await s.data<{ lines: LogLine[] }>({ type: 'jura:log' })).lines;
    expect(log.at(-1)).toMatchObject({ tool: 'add_comment', by: 'you', outcome: 'done' });
  });

  it('JA-08.3: denied, Claude gets your reason, and Jira is not changed', async () => {
    const s = await setup({ policy: { operations: presetModes('comment') } });
    const session = await prompt(s, 'CALL add_comment {"key":"ATK-1","body":"Nope"}');
    const { pending } = await drive(s, session, (_e, p) => p.length > 0);
    await s.data({ type: 'jura:deny', id: pending[0]!.id, reason: 'not before the release' });
    const { events } = await drive(s, session, ended);
    expect(said(events)).toContain('Refused (denied)');
    expect(said(events)).toContain('not before the release');
    expect(s.model.comments('ATK-1')).toHaveLength(1);
  });

  it('JA-08.4: approve all approves the waiting calls of one operation; don\'t ask again lets the next one through', async () => {
    const s = await setup({ policy: { operations: presetModes('ask') } });
    const session = await prompt(s, 'PARALLEL\nCALL add_comment {"key":"ATK-1","body":"one"}\nCALL add_comment {"key":"ATK-2","body":"two"}');
    const { pending } = await drive(s, session, (_e, p) => p.length === 2);
    await s.data({ type: 'jura:approve', id: pending[0]!.id, all: true, trust: true });
    await drive(s, session, ended);
    // JA-06.9: the pages are told, so the line above the prompt can say it.
    expect((await s.data<State>({ type: 'jura:state' })).trusted[session]).toEqual(['add_comment']);
    expect(s.model.comments('ATK-1').at(-1)?.body).toBe('one');
    expect(s.model.comments('ATK-2').at(-1)?.body).toBe('two');
    await prompt(s, 'CALL add_comment {"key":"ATK-2","body":"three"}', 'act', session);
    await drive(s, session, (e) => e.filter((x) => x.kind === 'done').length === 2);
    expect(s.model.comments('ATK-2').at(-1)?.body).toBe('three');
    // Not in another conversation.
    const other = await prompt(s, 'CALL add_comment {"key":"ATK-2","body":"four"}');
    expect((await drive(s, other, (_e, p) => p.length > 0)).pending).toHaveLength(1);
  });

  it('JA-08.5: an approval not answered in time is answered expired', async () => {
    const clock = { t: Date.now() };
    const s = await setup({ clock, policy: { operations: presetModes('comment'), approvalMinutes: 1 } });
    const session = await prompt(s, 'CALL add_comment {"key":"ATK-1","body":"late"}');
    await drive(s, session, (_e, p) => p.length > 0);
    clock.t += 61_000;
    const { events } = await drive(s, session, ended);
    expect(said(events)).toContain('Refused (expired)');
    expect(s.model.comments('ATK-1')).toHaveLength(1);
  }, 40_000);

  it('JA-09.1, JA-09.3: the mode is the service worker\'s; in Plan a change is refused', async () => {
    const s = await setup({ policy: { operations: { ...presetModes('read'), add_comment: 'allow' } } });
    const session = await prompt(s, 'TOOLS\nCALL add_comment {"key":"ATK-1","body":"x"}', 'plan');
    const { events } = await drive(s, session, ended);
    // Not offered in Plan, so refused at the bridge; and refused by the gate whatever the bridge says.
    expect(said(events)).not.toContain('add_comment, ');
    expect(said(events)).toContain('add_comment refused');
    expect(s.model.comments('ATK-1')).toHaveLength(1);
    expect((await s.data<State>({ type: 'jura:state' })).modes[session]).toBe('plan');
  });

  it('JA-06.6: turned off while a call waits, approving it is refused', async () => {
    const s = await setup({ policy: { operations: presetModes('comment') } });
    const session = await prompt(s, 'CALL add_comment {"key":"ATK-1","body":"x"}');
    const { pending } = await drive(s, session, (_e, p) => p.length > 0);
    const policy = (await s.data<State>({ type: 'jura:state' })).policy;
    await s.data({ type: 'jura:policy:set', policy: { ...policy, operations: { ...policy.operations, add_comment: 'off' } } });
    await s.data({ type: 'jura:approve', id: pending[0]!.id });
    const { events } = await drive(s, session, ended);
    expect(said(events)).toContain('Refused (off)');
    expect(s.model.comments('ATK-1')).toHaveLength(1);
  });

  it('JA-03.5: stop withdraws the calls that wait, and their cards', async () => {
    const s = await setup({ policy: { operations: presetModes('comment') } });
    const session = await prompt(s, 'CALL add_comment {"key":"ATK-1","body":"x"}');
    await drive(s, session, (_e, p) => p.length > 0);
    await s.data({ type: 'jura:stop', session });
    const { pending } = await drive(s, session, (e, p) => ended(e) && p.length === 0);
    expect(pending).toEqual([]);
    const log = (await s.data<{ lines: LogLine[] }>({ type: 'jura:log' })).lines;
    expect(log.at(-1)).toMatchObject({ outcome: 'withdrawn' });
  });
});
