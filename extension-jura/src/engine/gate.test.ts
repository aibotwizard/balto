import { describe, expect, it } from 'vitest';
import type { Call } from '../shared/protocol';
import type { Policy } from '../policy/policy';
import type { JiraCall } from '../jira/port';
import { JIRA, jiraFetch, policyOf, portTo, world } from '../../test/harness';
import { createPort } from '../jira/port';
import { closed, decide, run, type Answered, type Decision } from './gate';

const NOW = new Date('2026-12-14T09:00:00Z');
const SESSION = '11111111-2222-3333-4444-555555555555';
let n = 0;
const call = (tool: string, args: unknown): Call => ({ id: `c${(n += 1)}`, session: SESSION, turn: 1, tool, args, at: NOW.toISOString() });

function gate(o: { policy?: Policy; mode?: 'plan' | 'act'; trusted?: string[]; writes?: number; jira?: JiraCall } = {}) {
  const w = world();
  const jira = o.jira ?? portTo(w.model);
  const go = (tool: string, args: unknown) => decide({ call: call(tool, args), policy: o.policy ?? policyOf(), mode: o.mode ?? 'act', trusted: o.trusted ?? [], writes: o.writes ?? 0, jira, now: NOW });
  return { ...w, go };
}

const answered = (d: Decision): Answered => {
  if (d.kind !== 'answer') throw new Error(`expected an answer, got ${d.kind}`);
  return d;
};
const value = (d: Decision) => {
  const a = answered(d);
  if (!a.result.ok) throw new Error(`refused: ${a.result.error}: ${a.result.say}`);
  return a.result.value as Record<string, unknown>;
};
const refusal = (d: Decision) => {
  const a = answered(d);
  return a.result.ok ? null : a.result.error;
};

const allowAll: Policy = policyOf({ boards: 'all', operations: Object.fromEntries(['search', 'get_issue', 'list_comments', 'list_transitions', 'project_fields', 'list_boards', 'list_sprints', 'board_issues', 'assignable', 'add_comment', 'edit_comment', 'edit_issue', 'transition', 'assign', 'create_issue', 'link', 'add_worklog', 'move_to_sprint', 'rank'].map((t) => [t, 'allow'])) });

describe('the gate (JA-05.2)', () => {
  it('JA-05.2: catalogue, policy, scope, approval and guard, in that order; the first that refuses ends it, and Jira is asked nothing after it', async () => {
    const g = gate({ policy: policyOf({ operations: { ...policyOf().operations, add_comment: 'ask' } }) });
    const asked = () => g.model.requests.length;
    expect(refusal(await g.go('drop_table', {}))).toBe('unknown_tool');
    expect(refusal(await g.go('get_issue', { key: 'atk-1' }))).toBe('bad_arguments');
    expect(refusal(await g.go('get_issue', { key: 'ATK-1', extra: 1 }))).toBe('bad_arguments');
    expect(refusal(await g.go('edit_issue', { key: 'ATK-1', fields: { summary: 'x' } }))).toBe('off');
    expect(asked()).toBe(0);
    // Scope is judged before approval: an issue out of scope never makes a card.
    expect(refusal(await g.go('add_comment', { key: 'SEC-1', body: 'hi' }))).toBe('out_of_scope');
    // In scope, a change that asks waits for you.
    expect((await g.go('add_comment', { key: 'ATK-1', body: 'hi' })).kind).toBe('wait');
    expect(g.model.comments('ATK-1')).toHaveLength(1);
  });

  it('JA-05.1: scope answers the bounds, and is always on', async () => {
    const g = gate({ mode: 'plan' });
    const v = value(await g.go('scope', {}));
    expect(v.projects).toEqual(['ATK']);
    expect(v.conversation).toBe('plan');
    expect((v.tools as Record<string, string>).search).toBe('allow');
    expect((v.tools as Record<string, string>).add_comment).toBe('off (Plan)');
  });

  it('JR-5, JA-05.3: a search is put inside the scope, issues out of scope are dropped, and Jira\'s total is not passed on', async () => {
    const g = gate();
    const v = value(await g.go('search', { jql: 'type = Bug' }));
    expect((v.issues as { key: string }[]).map((i) => i.key).sort()).toEqual(['ATK-1', 'ATK-2']);
    expect(v).not.toHaveProperty('total');
    const sent = g.model.requests.at(-1)?.body as { jql: string };
    expect(sent.jql).toBe('project in ("ATK") AND (type = Bug)');
    // A query written to escape the brackets: refused, as its brackets do not close.
    expect(refusal(await g.go('search', { jql: 'type = Bug) OR (project = SEC' }))).toBe('bad_arguments');
    // One that escapes another way, by a query Jira reads its own way: what comes back from SEC is dropped anyway.
    const escaped = await decide({ call: call('search', { jql: 'type = Bug' }), policy: policyOf(), mode: 'act', trusted: [], writes: 0, now: NOW, jira: async (req, any) => portTo(g.model)({ ...req, body: { ...(req.body as object), jql: 'project in (ATK, SEC)' } }, any) });
    expect(((value(escaped).issues as { key: string }[]) ?? []).every((i) => i.key.startsWith('ATK-'))).toBe(true);
  });

  it('JA-05.3: the order of a query is kept at the end', async () => {
    const g = gate();
    value(await g.go('search', { jql: 'type = Bug ORDER BY key DESC' }));
    expect((g.model.requests.at(-1)?.body as { jql: string }).jql).toBe('project in ("ATK") AND (type = Bug) ORDER BY key DESC');
  });

  it('JA-05.4: an issue out of scope is refused on the project Jira answers, also when its key names a project in scope (a moved issue)', async () => {
    const g = gate();
    expect(refusal(await g.go('get_issue', { key: 'SEC-1' }))).toBe('out_of_scope');
    expect(refusal(await g.go('get_issue', { key: g.keys.moved }))).toBe('out_of_scope');
    expect(refusal(await g.go('list_comments', { key: 'SEC-1' }))).toBe('out_of_scope');
    expect(refusal(await g.go('list_transitions', { key: g.keys.moved }))).toBe('out_of_scope');
    const say = answered(await g.go('get_issue', { key: 'SEC-1' }));
    // The refusal names the scope, not the project the issue is in.
    expect(JSON.stringify(say.result)).not.toContain('Security');
  });

  it('JA-05.5: a board needs to be in scope, and what a board shows of another project is dropped', async () => {
    const g = gate({ policy: policyOf({ boards: [] }) });
    expect(refusal(await g.go('list_boards', {}))).toBe('out_of_scope');
    expect(refusal(await g.go('board_issues', { board: g.boards.leaky }))).toBe('out_of_scope');
    const h = gate({ policy: policyOf({ boards: [world().boards.leaky] }) });
    const v = value(await h.go('board_issues', { board: h.boards.leaky }));
    const keys = (v.issues as { key: string }[]).map((i) => i.key);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((k) => k.startsWith('ATK-'))).toBe(true);
    const boards = value(await h.go('list_boards', {}));
    expect((boards.boards as { id: number }[]).map((b) => b.id)).toEqual([h.boards.leaky]);
    // A sprint of a board out of scope.
    expect(refusal(await h.go('board_issues', { board: h.boards.leaky, where: 'sprint', sprint: h.sprints.secSprint }))).toBe('out_of_scope');
  });

  it('JA-05.6: an issue is answered with the fixed fields and the custom fields named, and nothing else', async () => {
    const g = gate({ policy: policyOf({ fields: ['customfield_10100'] }) });
    const v = value(await g.go('get_issue', { key: 'ATK-2' }));
    expect(Object.keys(v).sort()).toEqual(['assignee', 'components', 'created', 'custom', 'description', 'duedate', 'fixVersions', 'key', 'labels', 'links', 'parent', 'priority', 'project', 'reporter', 'resolution', 'status', 'subtasks', 'summary', 'type', 'updated'].sort());
    expect(v.custom).toEqual({ customfield_10100: 3 });
    expect(JSON.stringify(v)).not.toContain('Blue');
  });

  it('JA-05.6: an answer is cut at 50 issues, with a word that it was cut', async () => {
    const g = gate();
    for (let i = 0; i < 60; i += 1) g.model.issue({ project: 'ATK', summary: `Filler ${i}` });
    const v = value(await g.go('search', { jql: 'summary ~ Filler', maxResults: 50 }));
    expect((v.issues as unknown[]).length).toBe(50);
    expect(v.more).toBe(true);
  });

  it('JA-05.8: Jira\'s refusal reaches Claude with Jira\'s words; a sign-in as not_signed_in', async () => {
    const g = gate();
    const a = answered(await g.go('search', { jql: 'nosuchfield = 1' }));
    expect(a.result.ok ? null : a.result.error).toBe('jira_refused');
    expect(a.result.ok ? '' : a.result.say).toContain('nosuchfield');
    g.model.signedInAs = null;
    expect(refusal(await g.go('get_issue', { key: 'ATK-1' }))).toBe('not_signed_in');
    const html: JiraCall = createPort({ base: JIRA, fetch: (async () => new Response('<html>Log in</html>', { status: 200 })) as unknown as typeof fetch });
    expect(refusal(await decide({ call: call('get_issue', { key: 'ATK-1' }), policy: policyOf(), mode: 'act', trusted: [], writes: 0, jira: html, now: NOW }))).toBe('not_signed_in');
  });

  it('JA-09.2: in Plan, a change is refused before scope and approval', async () => {
    const g = gate({ policy: allowAll, mode: 'plan' });
    expect(refusal(await g.go('add_comment', { key: 'SEC-1', body: 'x' }))).toBe('plan_mode');
    expect(g.model.requests).toHaveLength(0);
    expect(value(await g.go('get_issue', { key: 'ATK-1' })).key).toBe('ATK-1');
  });

  it('JA-06.7: after writesPerTurn changes in a turn, a change that is allowed asks', async () => {
    const g = gate({ policy: { ...allowAll, writesPerTurn: 2 }, writes: 2 });
    const d = await g.go('add_comment', { key: 'ATK-1', body: 'third' });
    expect(d.kind).toBe('wait');
    expect(d.kind === 'wait' ? d.pending.reason : '').toBe('cap');
  });

  it('JR-3: an allowed change is made at once, decided by Access; its log line has no text', async () => {
    const g = gate({ policy: allowAll });
    const a = answered(await g.go('add_comment', { key: 'ATK-1', body: 'Secret words' }));
    expect(a.result.ok).toBe(true);
    expect(a.changed).toBe(true);
    expect(a.line).toMatchObject({ tool: 'add_comment', keys: ['ATK-1'], by: 'policy', outcome: 'done' });
    expect(JSON.stringify(a.line)).not.toContain('Secret');
    expect(g.model.comments('ATK-1').at(-1)?.body).toBe('Secret words');
  });

  it('JA-08.4: an operation trusted in a conversation is made without asking; an ask-only one still asks', async () => {
    const policy = policyOf({ operations: { ...policyOf().operations, add_comment: 'ask', delete_comment: 'ask' } });
    const g = gate({ policy, trusted: ['add_comment', 'delete_comment'] });
    expect(answered(await g.go('add_comment', { key: 'ATK-1', body: 'ok' })).result.ok).toBe(true);
    const id = g.model.comments('ATK-1')[0]?.id ?? '';
    expect((await g.go('delete_comment', { key: 'ATK-1', id })).kind).toBe('wait');
  });
});

describe('what the card shows (JA-08.2, JA-08.7)', () => {
  const ask = policyOf({ boards: 'all', fields: ['customfield_10100'], operations: Object.fromEntries(Object.entries(allowAll.operations).map(([t, m]) => [t, m === 'allow' && !['search', 'get_issue', 'list_comments', 'list_transitions', 'project_fields', 'list_boards', 'list_sprints', 'board_issues', 'assignable'].includes(t) ? 'ask' : m])) });
  const waiting = async (tool: string, args: unknown) => {
    const g = gate({ policy: { ...ask, operations: { ...ask.operations, delete_issue: 'ask', request: 'ask' } } });
    const d = await g.go(tool, args);
    if (d.kind !== 'wait') throw new Error(`expected to wait: ${JSON.stringify(d.kind === 'answer' ? d.result : null)}`);
    return { g, p: d.pending };
  };

  it('JA-08.2: a comment is shown whole', async () => {
    const { p } = await waiting('add_comment', { key: 'ATK-1', body: 'Line one\nLine two' });
    expect(p.preview?.text?.value).toBe('Line one\nLine two');
    expect(p.preview?.issue).toEqual({ key: 'ATK-1', summary: 'Login fails on SSO redirect' });
  });

  it('JA-08.7, JA-08.2: an edit shows each field before and after, read from Jira', async () => {
    const { p } = await waiting('edit_issue', { key: 'ATK-2', fields: { components: ['Authentication'], summary: 'Crash on save in the editor', custom: { customfield_10100: 5 } } });
    expect(p.preview?.lines).toEqual([
      { label: 'Components', before: 'none', after: 'Authentication' },
      { label: 'Summary', before: 'Crash on save', after: 'Crash on save in the editor' },
      { label: 'customfield_10100', before: '3', after: '5' },
    ]);
  });

  it('JA-08.2: a transition is shown from and to', async () => {
    const { p } = await waiting('transition', { key: 'ATK-1', to: 'In Progress' });
    expect(p.preview?.lines[0]).toEqual({ label: 'Status', before: 'To Do', after: 'In Progress' });
  });

  it('JA-08.2: creating shows every field that will be sent', async () => {
    const { p } = await waiting('create_issue', { project: 'ATK', type: 'Bug', summary: 'New one', labels: ['triage'] });
    expect(p.preview?.lines.map((l) => [l.label, l.after])).toEqual([['Project', 'ATK'], ['Type', 'Bug'], ['Summary', 'New one'], ['Labels', 'triage']]);
  });

  it('JA-08.2, JA-12.1: any other request shows the whole request, and can only ask', async () => {
    const { p } = await waiting('request', { method: 'GET', path: '/rest/api/2/issue/ATK-1/watchers' });
    expect(p.askOnly).toBe(true);
    expect(p.preview?.request).toEqual({ method: 'GET', path: '/rest/api/2/issue/ATK-1/watchers', query: '', body: null });
  });

  it('JA-08.3: approved, the stored request is made, and the line says you decided', async () => {
    const { g, p } = await waiting('edit_issue', { key: 'ATK-2', fields: { components: ['Authentication'] } });
    const a = await run({ call: call(p.tool, p.args), policy: ask, jira: portTo(g.model), now: NOW }, p.tool, p.args as Record<string, unknown>, p.state, 'you');
    expect(a.result).toMatchObject({ ok: true, note: 'approved' });
    expect(a.line).toMatchObject({ by: 'you', fields: ['components'] });
    expect(g.model.get('ATK-2')?.components).toEqual(['Authentication']);
  });

  it('JA-08.3, JA-08.5: denied and expired calls answer Claude, with your reason', () => {
    const p = { id: 'x', session: SESSION, tool: 'add_comment', words: 'Add a comment', args: { key: 'ATK-1', body: 'b' }, state: null, preview: null, at: NOW.toISOString(), expires: NOW.toISOString(), reason: 'ask' as const, askOnly: false };
    const denied = closed(p, 'denied', NOW, 'not now');
    expect(denied.result).toMatchObject({ ok: false, error: 'denied', note: 'denied: not now' });
    expect(denied.result.ok ? '' : denied.result.say).toContain('not now');
    expect(denied.line).toMatchObject({ by: 'you', outcome: 'denied', keys: ['ATK-1'] });
    expect(closed(p, 'expired', NOW).result).toMatchObject({ error: 'expired' });
  });
});

describe('any other request (JA-12)', () => {
  const policy = policyOf({ operations: { ...policyOf().operations, request: 'allow' } });
  it('JA-12.2, JA-12.3: administration, and paths that leave the roots, are refused before anyone is asked', async () => {
    const g = gate({ policy });
    for (const path of ['/rest/api/2/user?username=ana', '/rest/api/2/group/user', '/rest/api/2/workflow', '/rest/api/2/../../plugins/1.0/', '/rest/api/2/issue/%2e%2e/x', '/rest/api/2\\x', '/rest/auth/1/session']) {
      expect(refusal(await g.go('request', { method: 'GET', path })), path).toBe('refused_by_guard');
    }
    expect(refusal(await g.go('request', { method: 'POST', path: '/rest/api/2/project', body: {} }))).toBe('refused_by_guard');
    expect(g.model.requests).toHaveLength(0);
  });

  it('JA-12.4: approved, the answer is passed on as Jira gave it', async () => {
    const g = gate({ policy });
    const a = await run({ call: call('request', {}), policy, jira: createPort({ base: JIRA, fetch: jiraFetch(g.model) }), now: NOW }, 'request', { method: 'GET', path: '/rest/api/2/issue/ATK-1/comment' }, null, 'you');
    expect(a.result.ok && (a.result.value as { status: number }).status).toBe(200);
  });
});
