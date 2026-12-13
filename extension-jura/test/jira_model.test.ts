// Tests of the Jira in memory: its endpoints, its JQL, moves, the workflow and boards.

import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startStub } from '../e2e/jira-stub/server';
import { JiraModel } from './jira_model';
import { JqlError, matches, parseJql, parseQuery } from './jql';

const BASE = 'http://127.0.0.1:5300';

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let m: JiraModel;
let board: number;
let leakyBoard: number;
let active: number;
let future: number;
let closed: number;

/** ATK and SEC projects, two users, a few issues, two boards and three sprints. */
function seed(base = BASE): JiraModel {
  const model = new JiraModel(base);
  model.user('teo', 'Teo Tester');
  model.user('anna', 'Anna Admin');
  model.signedInAs = 'teo';
  model.project('ATK', 'Attack');
  model.project('SEC', 'Security');
  model.component('ATK', 'Backend');
  model.version('ATK', '1.0');
  board = model.board('ATK board', 'ATK');
  leakyBoard = model.board('ATK and SEC', 'ATK', ['SEC']);
  active = model.sprint(board, 'Sprint 1', 'active');
  future = model.sprint(board, 'Sprint 2', 'future');
  closed = model.sprint(board, 'Sprint 0', 'closed');
  model.issue({ project: 'ATK', type: 'Epic', summary: 'Login epic' }); // ATK-1
  model.issue({
    project: 'ATK',
    type: 'Bug',
    summary: 'Login fails on Safari',
    description: 'Steps: open the page',
    priority: 'High',
    labels: ['web', 'safari'],
    components: ['Backend'],
    fixVersions: ['1.0'],
    assignee: 'teo',
    reporter: 'anna',
    sprint: active,
    parent: 'ATK-1',
    custom: { customfield_10100: 3, customfield_10200: 'Falcons' },
  }); // ATK-2
  model.issue({ project: 'ATK', type: 'Story', summary: 'Password reset', status: 'In Progress', priority: 'Low', assignee: 'anna' }); // ATK-3
  model.issue({ project: 'ATK', summary: 'Old cleanup', status: 'Done', sprint: closed }); // ATK-4
  model.issue({ project: 'SEC', type: 'Bug', summary: 'Secret token leak', priority: 'Highest' }); // SEC-1
  model.comment('ATK-3', 'anna', 'Needs a mail template');
  return model;
}

function call(method: string, url: string, body?: unknown): { status: number; json: J } {
  const r = m.handle(method, url, body);
  return { status: r.status, json: r.json as J };
}

function search(jql: string, extra: J = {}): J {
  const r = call('POST', '/rest/api/2/search', { jql, ...extra });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return r.json;
}

const keys = (jql: string): string[] => search(jql).issues.map((i: J) => i.key);
const sorted = (jql: string): string[] => [...keys(jql)].sort();

beforeEach(() => {
  m = seed();
});

describe('authentication and routing', () => {
  it('answers 401 to every request when nobody is signed in, and records it', () => {
    m.signedInAs = null;
    for (const [method, url] of [
      ['GET', '/rest/api/2/myself'],
      ['POST', '/rest/api/2/search'],
      ['GET', '/rest/agile/1.0/board'],
    ] as const) {
      const r = call(method, url, {});
      expect(r.status).toBe(401);
      expect(r.json).toEqual({
        errorMessages: ['You are not authenticated. Authentication required to perform this operation.'],
        errors: {},
      });
    }
    expect(m.requests.map((r) => r.path)).toEqual(['/rest/api/2/myself', '/rest/api/2/search', '/rest/agile/1.0/board']);
  });

  it('answers an unknown resource 404 "null for uri" and records it', () => {
    const r = call('GET', '/rest/api/2/nope?x=1');
    expect(r.status).toBe(404);
    expect(r.json).toEqual({ errorMessages: [`null for uri: ${BASE}/rest/api/2/nope?x=1`] });
    expect(m.requests.at(-1)).toMatchObject({ method: 'GET', path: '/rest/api/2/nope', query: { x: '1' } });
  });

  it('answers a known resource with a wrong method 405', () => {
    expect(call('PATCH', '/rest/api/2/myself').status).toBe(405);
  });

  it('serves under a context path, and only there', () => {
    m = seed('http://127.0.0.1:5300/jira');
    expect(call('GET', '/jira/rest/api/2/myself').status).toBe(200);
    expect(call('GET', '/rest/api/2/myself').status).toBe(404);
    expect(call('GET', '/jira/rest/api/2/serverInfo').json['baseUrl']).toBe('http://127.0.0.1:5300/jira');
    const issue = call('GET', '/jira/rest/api/2/issue/ATK-2').json;
    expect(issue['self']).toMatch(/^http:\/\/127\.0\.0\.1:5300\/jira\/rest\/api\/2\/issue\/\d+$/);
  });

  it('records method, path, query, body and headers of each request', () => {
    m.handle('post', '/rest/api/2/search?validateQuery=strict', { jql: 'project = ATK' }, { 'Content-Type': 'application/json' });
    expect(m.requests).toEqual([
      {
        method: 'POST',
        path: '/rest/api/2/search',
        query: { validateQuery: 'strict' },
        body: { jql: 'project = ATK' },
        headers: { 'content-type': 'application/json' },
      },
    ]);
  });

  it('refuses a write with a foreign Origin when xsrfStrict is on, unless X-Atlassian-Token says no-check', () => {
    m.xsrfStrict = true;
    const body = { body: 'hi' };
    const r = m.handle('POST', '/rest/api/2/issue/ATK-2/comment', body, { Origin: 'chrome-extension://abc' });
    expect(r).toMatchObject({ status: 403, text: 'XSRF check failed' });
    expect(m.handle('POST', '/rest/api/2/issue/ATK-2/comment', body, { Origin: 'chrome-extension://abc', 'X-Atlassian-Token': 'no-check' }).status).toBe(201);
    expect(m.handle('GET', '/rest/api/2/myself', undefined, { Origin: 'chrome-extension://abc' }).status).toBe(200);
  });
});

describe('server, projects and fields', () => {
  it('answers myself with the signed-in user', () => {
    const me = call('GET', '/rest/api/2/myself').json;
    expect(me).toMatchObject({ name: 'teo', displayName: 'Teo Tester', emailAddress: 'teo@example.com', active: true, timeZone: 'Europe/Zurich' });
    expect(me['key']).toMatch(/^JIRAUSER\d+$/);
  });

  it('answers serverInfo as Jira 9.12 Server', () => {
    expect(call('GET', '/rest/api/2/serverInfo').json).toMatchObject({
      version: '9.12.0',
      versionNumbers: [9, 12, 0],
      deploymentType: 'Server',
      baseUrl: BASE,
    });
  });

  it('lists the projects', () => {
    const list = call('GET', '/rest/api/2/project').json as unknown as J[];
    expect(list.map((p) => [p['key'], p['name'], p['projectTypeKey']])).toEqual([
      ['ATK', 'Attack', 'software'],
      ['SEC', 'Security', 'software'],
    ]);
    expect(list[0]).toMatchObject({ id: expect.any(String), self: `${BASE}/rest/api/2/project/${list[0]?.['id']}` });
  });

  it('lists system and custom fields', () => {
    const list = call('GET', '/rest/api/2/field').json as unknown as J[];
    const byId = Object.fromEntries(list.map((f) => [f['id'], f]));
    expect(byId['summary']).toMatchObject({ name: 'Summary', custom: false, schema: { type: 'string', system: 'summary' } });
    expect(byId['customfield_10100']).toMatchObject({ name: 'Story Points', custom: true, schema: { type: 'number', customId: 10100 } });
    expect(byId['customfield_10200']).toMatchObject({ name: 'Team', custom: true, schema: { type: 'string' } });
    expect(byId['customfield_10007']).toMatchObject({ name: 'Sprint', custom: true, schema: { custom: 'com.pyxis.greenhopper.jira:gh-sprint' } });
  });
});

describe('issues', () => {
  it('answers an issue with the shapes of Jira', () => {
    const i = call('GET', '/rest/api/2/issue/ATK-2').json;
    expect(i['key']).toBe('ATK-2');
    expect(i['self']).toBe(`${BASE}/rest/api/2/issue/${i['id']}`);
    const f = i['fields'];
    expect(f).toMatchObject({
      summary: 'Login fails on Safari',
      description: 'Steps: open the page',
      issuetype: { name: 'Bug', subtask: false },
      status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } },
      resolution: null,
      priority: { name: 'High' },
      labels: ['web', 'safari'],
      components: [{ name: 'Backend' }],
      fixVersions: [{ name: '1.0' }],
      assignee: { name: 'teo', displayName: 'Teo Tester' },
      reporter: { name: 'anna' },
      project: { key: 'ATK', name: 'Attack' },
      parent: { key: 'ATK-1', fields: { summary: 'Login epic' } },
      issuelinks: [],
      subtasks: [],
      created: '2026-12-14T09:00:00.000+0000',
      updated: '2026-12-14T09:00:00.000+0000',
      duedate: null,
      customfield_10100: 3,
      customfield_10200: 'Falcons',
      customfield_10008: 'ATK-1',
      comment: { total: 0, comments: [] },
    });
    expect(f.customfield_10007).toEqual([expect.stringMatching(/^com\.atlassian\.greenhopper\.service\.sprint\.Sprint@\w+\[id=1,rapidViewId=1,state=ACTIVE,name=Sprint 1,/)]);
  });

  it('honours the fields parameter', () => {
    const f = call('GET', '/rest/api/2/issue/ATK-2?fields=summary,status,customfield_10100').json['fields'];
    expect(Object.keys(f).sort()).toEqual(['customfield_10100', 'status', 'summary']);
    const nav = call('GET', '/rest/api/2/issue/ATK-2?fields=*navigable,-description').json['fields'];
    expect(nav).not.toHaveProperty('description');
    expect(nav).not.toHaveProperty('comment');
    expect(nav).toHaveProperty('summary');
  });

  it('answers 404 to an unknown key', () => {
    expect(call('GET', '/rest/api/2/issue/ATK-99')).toEqual({ status: 404, json: { errorMessages: ['Issue Does Not Exist'], errors: {} } });
  });

  it('finds an issue by id and by a lower-case key', () => {
    const id = m.get('ATK-3')?.id;
    expect(call('GET', `/rest/api/2/issue/${id}`).json['key']).toBe('ATK-3');
    expect(call('GET', '/rest/api/2/issue/atk-3').json['key']).toBe('ATK-3');
  });

  it('edits fields with 204 and stamps updated', () => {
    m.now = new Date('2026-12-15T10:30:00Z');
    const r = call('PUT', '/rest/api/2/issue/ATK-3', {
      fields: {
        summary: 'Reset password',
        description: 'New text',
        labels: ['auth'],
        components: [{ name: 'Backend' }],
        fixVersions: [{ name: '1.0' }],
        priority: { name: 'Highest' },
        duedate: '2026-12-31',
        customfield_10100: 5,
      },
    });
    expect(r.status).toBe(204);
    expect(r.json).toBeUndefined();
    expect(m.get('ATK-3')).toMatchObject({
      summary: 'Reset password',
      description: 'New text',
      labels: ['auth'],
      components: ['Backend'],
      fixVersions: ['1.0'],
      priority: 'Highest',
      duedate: '2026-12-31',
      custom: { customfield_10100: 5 },
    });
    expect(call('GET', '/rest/api/2/issue/ATK-3?fields=updated').json['fields']['updated']).toBe('2026-12-15T10:30:00.000+0000');
  });

  it('applies update operations', () => {
    const r = call('PUT', '/rest/api/2/issue/ATK-2', {
      update: { labels: [{ add: 'mobile' }, { remove: 'safari' }], comment: [{ add: { body: 'Edited' } }] },
    });
    expect(r.status).toBe(204);
    expect(m.get('ATK-2')?.labels).toEqual(['web', 'mobile']);
    expect(m.comments('ATK-2').map((c) => c.body)).toEqual(['Edited']);
  });

  it('refuses an unknown component or version, and changes nothing', () => {
    const r = call('PUT', '/rest/api/2/issue/ATK-3', { fields: { summary: 'Changed', components: [{ name: 'Frontend' }], fixVersions: [{ name: '9.9' }] } });
    expect(r).toEqual({
      status: 400,
      json: { errorMessages: [], errors: { components: "Component name 'Frontend' is not valid", fixVersions: "Version name '9.9' is not valid" } },
    });
    expect(m.get('ATK-3')?.summary).toBe('Password reset');
  });

  it('refuses a field that cannot be set', () => {
    const r = call('PUT', '/rest/api/2/issue/ATK-3', { fields: { status: { name: 'Done' }, customfield_99999: 1 } });
    expect(r.status).toBe(400);
    expect(r.json['errors']).toEqual({
      status: "Field 'status' cannot be set. It is not on the appropriate screen, or unknown.",
      customfield_99999: "Field 'customfield_99999' cannot be set. It is not on the appropriate screen, or unknown.",
    });
  });

  it('creates an issue with 201 and allocates the next key of its project', () => {
    const r = call('POST', '/rest/api/2/issue', {
      fields: {
        project: { key: 'ATK' },
        issuetype: { name: 'Task' },
        summary: 'Write docs',
        description: 'All of them',
        labels: ['docs'],
        components: [{ name: 'Backend' }],
        priority: { name: 'Low' },
        assignee: { name: 'anna' },
      },
    });
    expect(r.status).toBe(201);
    expect(r.json).toEqual({ id: expect.any(String), key: 'ATK-5', self: `${BASE}/rest/api/2/issue/${r.json['id']}` });
    expect(m.get('ATK-5')).toMatchObject({ summary: 'Write docs', reporter: 'teo', assignee: 'anna', status: 'To Do', labels: ['docs'], priority: 'Low' });
    expect(call('POST', '/rest/api/2/issue', { fields: { project: { key: 'SEC' }, issuetype: { name: 'Bug' }, summary: 'x' } }).json['key']).toBe('SEC-2');
  });

  it('creates a sub-task under its parent', () => {
    const r = call('POST', '/rest/api/2/issue', { fields: { project: { key: 'ATK' }, issuetype: { name: 'Sub-task' }, summary: 'Part', parent: { key: 'ATK-3' } } });
    expect(r.status).toBe(201);
    const parent = call('GET', '/rest/api/2/issue/ATK-3?fields=subtasks').json['fields'];
    expect(parent.subtasks).toEqual([expect.objectContaining({ key: r.json['key'], fields: expect.objectContaining({ summary: 'Part', status: expect.objectContaining({ name: 'To Do' }) }) })]);
    expect(call('POST', '/rest/api/2/issue', { fields: { project: { key: 'ATK' }, issuetype: { name: 'Sub-task' }, summary: 'Orphan' } }).status).toBe(400);
  });

  it('refuses to create without project, type or summary', () => {
    const r = call('POST', '/rest/api/2/issue', { fields: { project: { key: 'NOPE' }, issuetype: { name: 'Thing' } } });
    expect(r).toEqual({
      status: 400,
      json: {
        errorMessages: [],
        errors: { project: 'valid project is required', issuetype: 'valid issue type is required', summary: 'You must specify a summary of the issue.' },
      },
    });
  });

  it('deletes an issue with 204', () => {
    expect(call('DELETE', '/rest/api/2/issue/ATK-3').status).toBe(204);
    expect(call('GET', '/rest/api/2/issue/ATK-3').status).toBe(404);
    expect(m.get('ATK-3')).toBeUndefined();
  });

  it('refuses to delete an issue with sub-tasks unless asked to', () => {
    m.issue({ project: 'ATK', type: 'Sub-task', summary: 'Child', parent: 'ATK-3' });
    expect(call('DELETE', '/rest/api/2/issue/ATK-3').status).toBe(400);
    expect(call('DELETE', '/rest/api/2/issue/ATK-3?deleteSubtasks=true').status).toBe(204);
    expect(m.get('ATK-5')).toBeUndefined();
  });
});

describe('comments', () => {
  it('lists, adds, edits and deletes comments', () => {
    const list = call('GET', '/rest/api/2/issue/ATK-3/comment').json;
    expect(list).toMatchObject({ startAt: 0, total: 1, comments: [{ body: 'Needs a mail template', author: { name: 'anna' } }] });
    expect(list['comments'][0]).toEqual({
      self: expect.stringContaining('/comment/'),
      id: expect.any(String),
      author: expect.objectContaining({ name: 'anna' }),
      body: 'Needs a mail template',
      updateAuthor: expect.objectContaining({ name: 'anna' }),
      created: '2026-12-14T09:00:00.000+0000',
      updated: '2026-12-14T09:00:00.000+0000',
    });

    m.now = new Date('2026-12-14T11:00:00Z');
    const added = call('POST', '/rest/api/2/issue/ATK-3/comment', { body: 'On it' });
    expect(added.status).toBe(201);
    expect(added.json).toMatchObject({ body: 'On it', author: { name: 'teo' }, created: '2026-12-14T11:00:00.000+0000' });
    expect(m.get('ATK-3')?.updated.toISOString()).toBe('2026-12-14T11:00:00.000Z');

    const id = added.json['id'];
    const edited = call('PUT', `/rest/api/2/issue/ATK-3/comment/${id}`, { body: 'Done soon' });
    expect(edited).toMatchObject({ status: 200, json: { body: 'Done soon' } });

    const page = call('GET', '/rest/api/2/issue/ATK-3/comment?startAt=1&maxResults=1').json;
    expect(page).toMatchObject({ startAt: 1, maxResults: 1, total: 2, comments: [{ body: 'Done soon' }] });

    expect(call('DELETE', `/rest/api/2/issue/ATK-3/comment/${id}`).status).toBe(204);
    expect(m.comments('ATK-3').map((c) => c.body)).toEqual(['Needs a mail template']);
    expect(call('DELETE', `/rest/api/2/issue/ATK-3/comment/${id}`).status).toBe(404);
  });

  it('refuses an empty comment', () => {
    expect(call('POST', '/rest/api/2/issue/ATK-3/comment', { body: ' ' })).toEqual({
      status: 400,
      json: { errorMessages: [], errors: { comment: 'Comment body can not be empty!' } },
    });
  });
});

describe('workflow', () => {
  const transitions = (key: string): [string, string, string][] =>
    call('GET', `/rest/api/2/issue/${key}/transitions`).json['transitions'].map((t: J) => [t.id, t.name, t.to.name]);

  it('offers only the transitions possible from the current status', () => {
    expect(transitions('ATK-2')).toEqual([
      ['11', 'Start Progress', 'In Progress'],
      ['21', 'Done', 'Done'],
    ]);
    expect(transitions('ATK-3')).toEqual([['21', 'Done', 'Done']]);
    expect(transitions('ATK-4')).toEqual([['31', 'Reopen', 'To Do']]);
  });

  it('moves an issue through the workflow, setting and clearing the resolution', () => {
    expect(call('POST', '/rest/api/2/issue/ATK-2/transitions', { transition: { id: '11' } }).status).toBe(204);
    expect(m.get('ATK-2')).toMatchObject({ status: 'In Progress', resolution: null });
    expect(call('POST', '/rest/api/2/issue/ATK-2/transitions', { transition: { id: '21' }, fields: { resolution: { name: "Won't Do" } } }).status).toBe(204);
    expect(m.get('ATK-2')).toMatchObject({ status: 'Done', resolution: "Won't Do" });
    const f = call('GET', '/rest/api/2/issue/ATK-2?fields=status,resolution').json['fields'];
    expect(f).toMatchObject({ status: { name: 'Done', statusCategory: { key: 'done' } }, resolution: { name: "Won't Do" } });
    expect(call('POST', '/rest/api/2/issue/ATK-2/transitions', { transition: { id: '31' } }).status).toBe(204);
    expect(m.get('ATK-2')).toMatchObject({ status: 'To Do', resolution: null });
  });

  it('sets resolution Done by default', () => {
    call('POST', '/rest/api/2/issue/ATK-3/transitions', { transition: { id: '21' } });
    expect(m.get('ATK-3')?.resolution).toBe('Done');
  });

  it('refuses a transition that is not possible', () => {
    expect(call('POST', '/rest/api/2/issue/ATK-2/transitions', { transition: { id: '31' } })).toEqual({
      status: 400,
      json: { errorMessages: ["Transition id '31' is not valid for this issue."], errors: {} },
    });
    expect(m.get('ATK-2')?.status).toBe('To Do');
  });
});

describe('assignee and users', () => {
  it('assigns and unassigns', () => {
    expect(call('PUT', '/rest/api/2/issue/ATK-3/assignee', { name: 'teo' }).status).toBe(204);
    expect(m.get('ATK-3')?.assignee).toBe('teo');
    expect(call('PUT', '/rest/api/2/issue/ATK-3/assignee', { name: null }).status).toBe(204);
    expect(m.get('ATK-3')?.assignee).toBeNull();
    expect(call('PUT', '/rest/api/2/issue/ATK-3/assignee', { name: 'ghost' })).toEqual({
      status: 400,
      json: { errorMessages: [], errors: { assignee: "User 'ghost' does not exist." } },
    });
  });

  it('searches assignable users', () => {
    const names = (q: string): string[] => (call('GET', `/rest/api/2/user/assignable/search?${q}`).json as unknown as J[]).map((u) => u['name']);
    expect(names('issueKey=ATK-2&username=an')).toEqual(['anna']);
    expect(names('issueKey=ATK-2')).toEqual(['teo', 'anna']);
    expect(names('project=ATK&username=Tester')).toEqual(['teo']);
    expect(call('GET', '/rest/api/2/user/assignable/search?username=a').status).toBe(400);
  });
});

describe('create metadata', () => {
  it('lists issue types and their fields', () => {
    const types = call('GET', '/rest/api/2/issue/createmeta/ATK/issuetypes').json['values'] as J[];
    expect(types.map((t) => [t['name'], t['subtask']])).toContainEqual(['Bug', false]);
    expect(types.map((t) => [t['name'], t['subtask']])).toContainEqual(['Sub-task', true]);
    const bug = types.find((t) => t['name'] === 'Bug');
    const fields = call('GET', `/rest/api/2/issue/createmeta/ATK/issuetypes/${bug?.['id']}`).json['values'] as J[];
    expect(fields.find((f) => f['fieldId'] === 'summary')).toMatchObject({ name: 'Summary', required: true });
    expect(fields.find((f) => f['fieldId'] === 'components')?.['allowedValues']).toEqual([expect.objectContaining({ name: 'Backend' })]);
    expect(call('GET', '/rest/api/2/issue/createmeta/NOPE/issuetypes').status).toBe(404);
  });
});

describe('issue links', () => {
  it('creates, reads and deletes a link; each issue shows its side', () => {
    const r = m.handle('POST', '/rest/api/2/issueLink', { type: { name: 'Blocks' }, inwardIssue: { key: 'ATK-2' }, outwardIssue: { key: 'ATK-3' } });
    expect(r.status).toBe(201);
    expect(r.json).toBeUndefined();
    const id = r.headers?.['Location']?.split('/').pop() ?? '';

    const blocker = call('GET', '/rest/api/2/issue/ATK-2?fields=issuelinks').json['fields']['issuelinks'];
    expect(blocker).toEqual([
      expect.objectContaining({ id, type: expect.objectContaining({ name: 'Blocks', inward: 'is blocked by', outward: 'blocks' }), outwardIssue: expect.objectContaining({ key: 'ATK-3', fields: expect.objectContaining({ summary: 'Password reset', status: expect.objectContaining({ name: 'In Progress' }) }) }) }),
    ]);
    const blocked = call('GET', '/rest/api/2/issue/ATK-3?fields=issuelinks').json['fields']['issuelinks'];
    expect(blocked).toEqual([expect.objectContaining({ id, inwardIssue: expect.objectContaining({ key: 'ATK-2' }) })]);

    expect(call('GET', `/rest/api/2/issueLink/${id}`).json).toMatchObject({ id, type: { name: 'Blocks' }, inwardIssue: { key: 'ATK-2' }, outwardIssue: { key: 'ATK-3' } });
    expect(call('DELETE', `/rest/api/2/issueLink/${id}`).status).toBe(204);
    expect(call('GET', `/rest/api/2/issueLink/${id}`).status).toBe(404);
    expect(call('GET', '/rest/api/2/issue/ATK-2?fields=issuelinks').json['fields']['issuelinks']).toEqual([]);
  });

  it('knows Blocks, Relates and Duplicate, and refuses another type', () => {
    const types = call('GET', '/rest/api/2/issueLinkType').json['issueLinkTypes'].map((t: J) => [t.name, t.inward, t.outward]);
    expect(types).toEqual([
      ['Blocks', 'is blocked by', 'blocks'],
      ['Duplicate', 'is duplicated by', 'duplicates'],
      ['Relates', 'relates to', 'relates to'],
    ]);
    expect(call('POST', '/rest/api/2/issueLink', { type: { name: 'Clones' }, inwardIssue: { key: 'ATK-2' }, outwardIssue: { key: 'ATK-3' } }).status).toBe(404);
  });
});

describe('worklog', () => {
  it('logs work with 201', () => {
    const r = call('POST', '/rest/api/2/issue/ATK-2/worklog', { timeSpent: '1h 30m', started: '2026-12-14T08:00:00.000+0000', comment: 'Debugging' });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ timeSpent: '1h 30m', timeSpentSeconds: 5400, started: '2026-12-14T08:00:00.000+0000', author: { name: 'teo' } });
    expect(call('GET', '/rest/api/2/issue/ATK-2/worklog').json).toMatchObject({ total: 1, worklogs: [{ timeSpentSeconds: 5400 }] });
    expect(call('POST', '/rest/api/2/issue/ATK-2/worklog', { timeSpent: 'a while' }).status).toBe(400);
  });
});

describe('search and JQL', () => {
  it('answers a search with Jira paging, POST and GET', () => {
    const r = search('project = ATK ORDER BY key ASC');
    expect(r).toMatchObject({ startAt: 0, maxResults: 50, total: 4 });
    expect(r['issues'].map((i: J) => i.key)).toEqual(['ATK-1', 'ATK-2', 'ATK-3', 'ATK-4']);
    const page = search('project = ATK ORDER BY key ASC', { startAt: 1, maxResults: 2 });
    expect(page).toMatchObject({ startAt: 1, maxResults: 2, total: 4 });
    expect(page['issues'].map((i: J) => i.key)).toEqual(['ATK-2', 'ATK-3']);
    const get = call('GET', `/rest/api/2/search?jql=${encodeURIComponent('project = SEC')}&fields=summary`).json;
    expect(get['issues']).toEqual([expect.objectContaining({ key: 'SEC-1', fields: { summary: 'Secret token leak' } })]);
  });

  it('answers navigable fields by default and the fields asked for', () => {
    const [issue] = search('key = ATK-3')['issues'];
    expect(issue.fields).toHaveProperty('summary');
    expect(issue.fields).not.toHaveProperty('comment');
    const [slim] = search('key = ATK-3', { fields: ['summary', 'comment'] })['issues'];
    expect(Object.keys(slim.fields).sort()).toEqual(['comment', 'summary']);
  });

  it('evaluates the escape: AND binds tighter than OR, so SEC issues come back', () => {
    expect(sorted('project in ("ATK") AND (type = Bug) OR (project = SEC)')).toEqual(['ATK-2', 'SEC-1']);
    expect(sorted('project in ("ATK") AND ((type = Bug) OR (project = SEC))')).toEqual(['ATK-2']);
  });

  it('supports =, !=, in, not in, and case-insensitive keywords and values', () => {
    expect(sorted('status = "In Progress"')).toEqual(['ATK-3']);
    expect(sorted("status = 'in progress'")).toEqual(['ATK-3']);
    expect(sorted('project = ATK and status != Done')).toEqual(['ATK-1', 'ATK-2', 'ATK-3']);
    expect(sorted('priority IN (High, Highest)')).toEqual(['ATK-2', 'SEC-1']);
    expect(sorted('project = Attack AND issuetype not in (Epic, Bug)')).toEqual(['ATK-3', 'ATK-4']);
    expect(sorted('resolution = Done')).toEqual(['ATK-4']);
  });

  it('never matches an EMPTY field with !=, not in or NOT', () => {
    expect(sorted('assignee != anna')).toEqual(['ATK-2']);
    expect(sorted('assignee not in (anna)')).toEqual(['ATK-2']);
    expect(sorted('NOT assignee = anna')).toEqual(['ATK-2']);
    expect(sorted('labels != web')).toEqual([]);
  });

  it('supports is EMPTY, is not EMPTY and is null', () => {
    expect(sorted('assignee is EMPTY')).toEqual(['ATK-1', 'ATK-4', 'SEC-1']);
    expect(sorted('assignee IS NOT empty')).toEqual(['ATK-2', 'ATK-3']);
    expect(sorted('resolution is null AND project = SEC')).toEqual(['SEC-1']);
    expect(sorted('assignee = EMPTY')).toEqual(['ATK-1', 'ATK-4', 'SEC-1']);
  });

  it('supports ~ on text fields, and text ~ searches summary, description and comments', () => {
    expect(sorted('summary ~ login')).toEqual(['ATK-1', 'ATK-2']);
    expect(sorted('description ~ "open the"')).toEqual(['ATK-2']);
    expect(sorted('text ~ "mail template"')).toEqual(['ATK-3']);
    expect(sorted('text ~ token')).toEqual(['SEC-1']);
    expect(sorted('summary !~ login AND project = ATK')).toEqual(['ATK-3', 'ATK-4']);
  });

  it('supports NOT, parentheses, && and ||', () => {
    expect(sorted('NOT (project = ATK)')).toEqual(['SEC-1']);
    expect(sorted('project = ATK && (priority = Low || priority = High)')).toEqual(['ATK-2', 'ATK-3']);
    expect(sorted('NOT (status = Done OR project = SEC)')).toEqual(['ATK-1', 'ATK-2', 'ATK-3']);
  });

  it('supports the people, labels, component, fixVersion and parent fields', () => {
    expect(sorted('assignee = currentUser()')).toEqual(['ATK-2']);
    expect(sorted('reporter = anna')).toEqual(['ATK-2']);
    expect(sorted('labels = safari')).toEqual(['ATK-2']);
    expect(sorted('labels in (web, nope)')).toEqual(['ATK-2']);
    expect(sorted('component = Backend')).toEqual(['ATK-2']);
    expect(sorted('fixVersion = "1.0"')).toEqual(['ATK-2']);
    expect(sorted('parent = ATK-1')).toEqual(['ATK-2']);
    expect(sorted('"Epic Link" = ATK-1')).toEqual(['ATK-2']);
    expect(sorted('key = ATK-3 OR issuekey = SEC-1')).toEqual(['ATK-3', 'SEC-1']);
  });

  it('supports sprint by id, by name and with the sprint functions', () => {
    expect(sorted(`sprint = ${active}`)).toEqual(['ATK-2']);
    expect(sorted('sprint = "Sprint 1"')).toEqual(['ATK-2']);
    expect(sorted('sprint in openSprints()')).toEqual(['ATK-2']);
    expect(sorted('sprint in closedSprints()')).toEqual(['ATK-4']);
    expect(sorted('sprint is EMPTY')).toEqual(['ATK-1', 'ATK-3', 'SEC-1']);
  });

  it('supports custom fields by cf[id] and by name', () => {
    expect(sorted('cf[10100] = 3')).toEqual(['ATK-2']);
    expect(sorted('"Story Points" > 2')).toEqual(['ATK-2']);
    expect(sorted('Team ~ falcon')).toEqual(['ATK-2']);
  });

  it('applies ORDER BY key, priority, rank, created and updated', () => {
    expect(keys('ORDER BY key DESC')).toEqual(['SEC-1', 'ATK-4', 'ATK-3', 'ATK-2', 'ATK-1']);
    expect(keys('priority is not EMPTY order by priority desc, key asc')).toEqual(['SEC-1', 'ATK-2', 'ATK-1', 'ATK-4', 'ATK-3']);
    expect(keys('project = ATK ORDER BY Rank ASC')).toEqual(['ATK-1', 'ATK-2', 'ATK-3', 'ATK-4']);
    m.now = new Date('2026-12-14T10:00:00Z');
    call('PUT', '/rest/api/2/issue/ATK-1', { fields: { summary: 'Login epic v2' } });
    expect(keys('project = ATK ORDER BY updated DESC, key ASC')[0]).toBe('ATK-1');
    expect(keys('project = ATK ORDER BY created ASC, key DESC')).toEqual(['ATK-4', 'ATK-3', 'ATK-2', 'ATK-1']);
    expect(sorted('updated > "2026-12-14 09:30"')).toEqual(['ATK-1']);
    expect(sorted('updated >= -10m')).toEqual(['ATK-1']);
  });

  it('matches an empty query to every issue', () => {
    expect(search('')['total']).toBe(5);
  });

  it('answers a syntax error 400 with "Error in the JQL Query"', () => {
    for (const jql of ['project = ATK AND', 'project = (ATK', '(project = ATK', 'project ATK', 'summary ~ "open', 'project = ATK ORDER key']) {
      const r = call('POST', '/rest/api/2/search', { jql });
      expect(r.status, jql).toBe(400);
      expect(r.json['errorMessages'][0], jql).toMatch(/^Error in the JQL Query: /);
      expect(r.json['errors']).toEqual({});
    }
  });

  it('answers an unknown field, operator, function or value 400 as Jira words it', () => {
    const msg = (jql: string): string => call('POST', '/rest/api/2/search', { jql }).json['errorMessages'][0];
    expect(msg('flavour = vanilla')).toBe("Field 'flavour' does not exist or you do not have permission to view it.");
    expect(msg('project ~ ATK')).toBe("The operator '~' is not supported by the 'project' field.");
    expect(msg('assignee = me()')).toBe("Unable to find JQL function 'me()'.");
    expect(msg('project = NOPE')).toBe("The value 'NOPE' does not exist for the field 'project'.");
    expect(msg('key = ATK-99')).toBe("An issue with key 'ATK-99' does not exist for field 'key'.");
    expect(call('POST', '/rest/api/2/search', { jql: 'project = NOPE', validateQuery: 'warn' }).status).toBe(200);
  });
});

describe('jql module', () => {
  const issue = { project: [{ aliases: ['ATK', 'Attack'] }], labels: [] };

  it('parses and evaluates without a model', () => {
    expect(matches(parseJql('project = atk'), issue)).toBe(true);
    expect(matches(parseJql('project = SEC OR labels is EMPTY'), issue)).toBe(true);
    expect(matches(parseJql('NOT project in (ATK, SEC)'), issue)).toBe(false);
    expect(parseQuery('status = 1 order by key desc, priority').orderBy).toEqual([
      { field: 'issuekey', dir: 'desc' },
      { field: 'priority', dir: 'asc' },
    ]);
  });

  it('throws JqlError on bad input', () => {
    expect(() => parseJql('project in ATK')).toThrow(JqlError);
    expect(() => parseJql('summary = x')).toThrow("The operator '=' is not supported by the 'summary' field.");
    expect(() => parseJql('created > yesterday')).toThrow(/Date value 'yesterday' for field 'created' is invalid/);
    expect(() => parseJql('project = ATK ORDER BY text')).toThrow("Not able to sort using field 'text'.");
  });
});

describe('moves', () => {
  it('gives a moved issue a new key; the old key keeps resolving to it', () => {
    const newKey = m.move('ATK-3', 'SEC');
    expect(newKey).toBe('SEC-2');
    const viaOld = call('GET', '/rest/api/2/issue/ATK-3').json;
    expect(viaOld['key']).toBe('SEC-2');
    expect(viaOld['fields']['project']).toMatchObject({ key: 'SEC' });
    expect(m.get('ATK-3')?.key).toBe('SEC-2');
    expect(keys('key = ATK-3')).toEqual(['SEC-2']);
    expect(sorted('project = ATK')).toEqual(['ATK-1', 'ATK-2', 'ATK-4']);
    // The old key's number is not reused.
    expect(m.issue({ project: 'ATK', summary: 'New' })).toBe('ATK-5');
  });

  it('writes through the old key land on the moved issue', () => {
    m.move('ATK-3', 'SEC');
    expect(call('POST', '/rest/api/2/issue/ATK-3/comment', { body: 'Hello' }).status).toBe(201);
    expect(m.comments('SEC-2').map((c) => c.body)).toContain('Hello');
  });
});

describe('agile', () => {
  it('lists boards and answers one', () => {
    const r = call('GET', '/rest/agile/1.0/board').json;
    expect(r).toMatchObject({ startAt: 0, maxResults: 50, total: 2, isLast: true });
    expect(r['values'][0]).toMatchObject({ id: board, name: 'ATK board', type: 'scrum', location: { projectKey: 'ATK', projectName: 'Attack' } });
    expect(call('GET', `/rest/agile/1.0/board/${leakyBoard}`).json).toMatchObject({ id: leakyBoard, name: 'ATK and SEC' });
    expect(call('GET', '/rest/agile/1.0/board?projectKeyOrId=SEC').json['values'].map((b: J) => b.id)).toEqual([leakyBoard]);
    expect(call('GET', '/rest/agile/1.0/board/99').status).toBe(404);
    const page = call('GET', '/rest/agile/1.0/board?maxResults=1').json;
    expect(page).toMatchObject({ maxResults: 1, total: 2, isLast: false });
  });

  it('lists sprints of a board by state, and answers one', () => {
    const states = (q: string): string[] => call('GET', `/rest/agile/1.0/board/${board}/sprint${q}`).json['values'].map((s: J) => s.name);
    expect(states('')).toEqual(['Sprint 1', 'Sprint 2', 'Sprint 0']);
    expect(states('?state=active,future')).toEqual(['Sprint 1', 'Sprint 2']);
    expect(call('GET', `/rest/agile/1.0/board/${board}/sprint`).json['isLast']).toBe(true);
    expect(call('GET', `/rest/agile/1.0/sprint/${active}`).json).toMatchObject({
      id: active,
      name: 'Sprint 1',
      state: 'active',
      originBoardId: board,
      startDate: '2026-12-07T09:00:00.000+0000',
    });
    expect(call('GET', '/rest/agile/1.0/sprint/99').status).toBe(404);
  });

  it('answers the issues of a board, in rank order; a board with two projects shows both', () => {
    const boardKeys = (id: number, extra = ''): string[] => call('GET', `/rest/agile/1.0/board/${id}/issue${extra}`).json['issues'].map((i: J) => i.key);
    expect(boardKeys(board)).toEqual(['ATK-1', 'ATK-2', 'ATK-3', 'ATK-4']);
    expect(boardKeys(leakyBoard)).toEqual(['ATK-1', 'ATK-2', 'ATK-3', 'ATK-4', 'SEC-1']);
    expect(boardKeys(leakyBoard, `?jql=${encodeURIComponent('type = Bug')}`)).toEqual(['ATK-2', 'SEC-1']);
    const r = call('GET', `/rest/agile/1.0/board/${board}/issue?maxResults=2`).json;
    expect(r).toMatchObject({ startAt: 0, maxResults: 2, total: 4 });
  });

  it('adds the agile fields to an issue', () => {
    const [i] = call('GET', `/rest/agile/1.0/board/${board}/issue?jql=key%3DATK-2`).json['issues'];
    expect(i.fields.sprint).toMatchObject({ id: active, name: 'Sprint 1', state: 'active' });
    expect(i.fields.closedSprints).toEqual([]);
    expect(i.fields.epic).toMatchObject({ key: 'ATK-1', name: 'Login epic' });
  });

  it('answers the backlog and the issues of a sprint', () => {
    const list = (url: string): string[] => call('GET', url).json['issues'].map((i: J) => i.key);
    expect(list(`/rest/agile/1.0/board/${board}/backlog`)).toEqual(['ATK-1', 'ATK-3']);
    expect(list(`/rest/agile/1.0/board/${leakyBoard}/backlog`)).toEqual(['ATK-1', 'ATK-3', 'SEC-1']);
    expect(list(`/rest/agile/1.0/board/${board}/sprint/${active}/issue`)).toEqual(['ATK-2']);
    expect(list(`/rest/agile/1.0/sprint/${closed}/issue`)).toEqual(['ATK-4']);
  });

  it('moves issues to a sprint and back to the backlog', () => {
    expect(call('POST', `/rest/agile/1.0/sprint/${future}/issue`, { issues: ['ATK-2', 'ATK-3'] }).status).toBe(204);
    expect(m.get('ATK-2')?.sprintIds).toEqual([future]);
    expect(sorted(`sprint = ${future}`)).toEqual(['ATK-2', 'ATK-3']);
    expect(call('POST', '/rest/agile/1.0/backlog/issue', { issues: ['ATK-3'] }).status).toBe(204);
    expect(m.get('ATK-3')?.sprintIds).toEqual([]);
    expect(call('POST', `/rest/agile/1.0/sprint/${closed}/issue`, { issues: ['ATK-3'] }).status).toBe(400);
    expect(call('POST', `/rest/agile/1.0/sprint/${future}/issue`, { issues: ['ATK-99'] }).status).toBe(400);
  });

  it('keeps a closed sprint in the issue history when it moves on', () => {
    call('POST', `/rest/agile/1.0/sprint/${active}/issue`, { issues: ['ATK-4'] });
    expect(m.get('ATK-4')?.sprintIds).toEqual([closed, active]);
    const f = call('GET', '/rest/agile/1.0/issue/ATK-4').json['fields'];
    expect(f['sprint']).toMatchObject({ id: active });
    expect(f['closedSprints']).toEqual([expect.objectContaining({ id: closed })]);
  });

  it('ranks issues before or after another, and boards follow the rank', () => {
    expect(call('PUT', '/rest/agile/1.0/issue/rank', { issues: ['ATK-4', 'ATK-3'], rankBeforeIssue: 'ATK-1' }).status).toBe(204);
    expect(call('GET', `/rest/agile/1.0/board/${board}/issue`).json['issues'].map((i: J) => i.key)).toEqual(['ATK-4', 'ATK-3', 'ATK-1', 'ATK-2']);
    expect(call('PUT', '/rest/agile/1.0/issue/rank', { issues: ['ATK-4'], rankAfterIssue: 'ATK-2' }).status).toBe(204);
    expect(keys('project = ATK ORDER BY rank')).toEqual(['ATK-3', 'ATK-1', 'ATK-2', 'ATK-4']);
    expect(call('PUT', '/rest/agile/1.0/issue/rank', { issues: ['ATK-4'] }).status).toBe(400);
  });
});

describe('stub server', () => {
  let server: import('node:http').Server | undefined;
  afterEach(async () => {
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    server = undefined;
  });

  it('serves the model over HTTP: JSON, 204 with no body, 401, and the browse page', async () => {
    server = await startStub(m, 0);
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const me = await fetch(`${url}/rest/api/2/myself`);
    expect(me.status).toBe(200);
    expect(me.headers.get('content-type')).toMatch(/application\/json/);
    expect(await me.json()).toMatchObject({ name: 'teo' });

    const put = await fetch(`${url}/rest/api/2/issue/ATK-3`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { summary: 'Over HTTP' } }),
    });
    expect(put.status).toBe(204);
    expect(await put.text()).toBe('');
    expect(m.get('ATK-3')?.summary).toBe('Over HTTP');
    expect(m.requests.at(-1)).toMatchObject({ method: 'PUT', path: '/rest/api/2/issue/ATK-3', body: { fields: { summary: 'Over HTTP' } } });

    const page = await fetch(`${url}/browse/ATK-3`);
    expect(await page.text()).toContain('<title>[ATK-3] Over HTTP - Jira</title>');

    m.signedInAs = null;
    const out = await fetch(`${url}/rest/api/2/myself`);
    expect(out.status).toBe(401);
    expect(await out.json()).toMatchObject({ errorMessages: ['You are not authenticated. Authentication required to perform this operation.'] });
  });
});
