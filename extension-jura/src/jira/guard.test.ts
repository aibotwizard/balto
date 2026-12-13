import { describe, expect, it } from 'vitest';
import { refusal } from './guard';
import { scoped, splitOrder, unbalanced } from './jql';
import { createPort, urlOf } from './port';

describe('the guard (JR-2, JR-6)', () => {
  it('JR-2: the catalogue\'s shapes pass; anything else is refused', () => {
    const ok = [
      ['GET', '/rest/api/2/issue/ATK-12'],
      ['PUT', '/rest/api/2/issue/ATK-12'],
      ['POST', '/rest/api/2/issue/ATK-12/comment'],
      ['DELETE', '/rest/api/2/issue/ATK-12/comment/10001'],
      ['POST', '/rest/api/2/search'],
      ['GET', '/rest/agile/1.0/board/7/sprint/3/issue'],
      ['PUT', '/rest/agile/1.0/issue/rank'],
    ] as const;
    for (const [method, path] of ok) expect(refusal({ method, path }), `${method} ${path}`).toBeNull();
    const bad = [
      ['GET', '/rest/api/2/user?username=x'],
      ['DELETE', '/rest/api/2/project/ATK'],
      ['POST', '/rest/api/2/issue/ATK-12/attachments'],
      ['GET', '/rest/api/2/issue/atk-12'],
      ['GET', '/rest/api/2/issue/ATK-12/../../serverInfo'],
      ['PATCH', '/rest/api/2/issue/ATK-12'],
      ['GET', '/secure/Dashboard.jspa'],
    ] as const;
    for (const [method, path] of bad) expect(refusal({ method: method as 'GET', path }), `${method} ${path}`).not.toBeNull();
    expect(refusal({ method: 'GET', path: '/rest/api/2/issue/ATK-1', query: { expand: 'changelog' } })).not.toBeNull();
  });

  it('JA-12.2, JA-12.3, JR-6: any other request stays under the roots and away from administration', () => {
    expect(refusal({ method: 'GET', path: '/rest/api/2/issue/ATK-1/watchers' }, true)).toBeNull();
    expect(refusal({ method: 'POST', path: '/rest/agile/1.0/sprint' }, true)).toBeNull();
    expect(refusal({ method: 'GET', path: '/rest/api/2/user/assignable/search' }, true)).toBeNull();
    for (const path of ['/rest/api/2/user', '/rest/api/2/groups/picker', '/rest/api/2/permissionscheme', '/rest/api/2/workflowscheme/1', '/rest/api/2/project/ATK/role/10002', '/rest/api/2/reindex', '/rest/api/2/application-properties', '/rest/api/2/../../plugins', '/rest/api/2/./x', '/rest/api/2//x', '/rest/api/2/a%2Fb', '/rest/api/2/a\\b', '/rest/auth/1/session', '/rest/api/3/issue/ATK-1']) {
      expect(refusal({ method: 'GET', path }, true), path).not.toBeNull();
    }
    for (const path of ['/rest/api/2/project', '/rest/api/2/version', '/rest/api/2/component/1', '/rest/agile/1.0/board', '/rest/agile/1.0/board/3/configuration']) {
      expect(refusal({ method: 'POST', path }, true), path).not.toBeNull();
      expect(refusal({ method: 'GET', path }, true), path).toBeNull();
    }
  });

  it('JR-1: the port makes no request the guard refuses, and none that leaves your Jira', async () => {
    const sent: string[] = [];
    const port = createPort({ base: 'https://jira.example/jira', fetch: (async (url: string) => (sent.push(url), new Response('{}'))) as unknown as typeof fetch });
    expect(await port({ method: 'GET', path: '/rest/api/2/serverInfo/../../x' })).toMatchObject({ ok: false, error: 'refused_by_guard' });
    expect(await port({ method: 'GET', path: '/rest/api/2/issue/ATK-1', query: { fields: 'summary' } })).toMatchObject({ ok: true, status: 200 });
    expect(sent).toEqual(['https://jira.example/jira/rest/api/2/issue/ATK-1?fields=summary']);
    expect(urlOf('https://jira.example/jira', { method: 'GET', path: '/rest/api/2/myself' })).toBe('https://jira.example/jira/rest/api/2/myself');
  });

  it('JR-2: changes carry Jira\'s XSRF header, and every request your session', async () => {
    const inits: RequestInit[] = [];
    const port = createPort({ base: 'https://jira.example', fetch: (async (_u: string, init: RequestInit) => (inits.push(init), new Response(null, { status: 204 }))) as unknown as typeof fetch });
    await port({ method: 'PUT', path: '/rest/api/2/issue/ATK-1', body: { fields: {} } });
    expect(inits[0]).toMatchObject({ credentials: 'include', method: 'PUT', headers: { 'X-Atlassian-Token': 'no-check', 'Content-Type': 'application/json' } });
  });
});

describe('the scope around a query (JA-05.3)', () => {
  it('JA-05.3: the scope, the query in brackets, the order at the end', () => {
    expect(scoped(['ATK', 'OPS'], 'status = "In Progress" order by rank')).toEqual({ ok: true, jql: 'project in ("ATK", "OPS") AND (status = "In Progress") ORDER BY rank' });
    expect(scoped(['ATK'], 'ORDER BY created DESC')).toEqual({ ok: true, jql: 'project in ("ATK") ORDER BY created DESC' });
    expect(scoped('all', 'type = Bug')).toEqual({ ok: true, jql: 'type = Bug' });
    expect(scoped([], 'type = Bug').ok).toBe(false);
  });

  it('JA-05.3: a query whose brackets or quotes do not close is refused', () => {
    expect(unbalanced('a) OR (b')).not.toBeNull();
    expect(unbalanced('summary ~ "x')).not.toBeNull();
    expect(unbalanced('summary ~ "a (b" AND (c)')).toBeNull();
    expect(scoped(['ATK'], 'x = 1) OR (project = SEC').ok).toBe(false);
  });

  it('an ORDER BY inside quotes is not the order', () => {
    expect(splitOrder('summary ~ "order by me"')).toEqual({ where: 'summary ~ "order by me"', order: null });
  });
});

describe('through a Jira tab (JA-13)', () => {
  it('JA-13.1: the request is made by a script in a tab of your Jira, with the page\'s own session, after the guard', async () => {
    const injected: { tabId: number; args: [string, RequestInit] }[] = [];
    const tabs = {
      query: async (q: { url: string }) => (q.url === 'https://jira.example/*' ? [{ id: 4 }] : []),
      executeScript: async (i: { target: { tabId: number }; args: [string, RequestInit] }) => (injected.push({ tabId: i.target.tabId, args: i.args }), [{ result: { status: 200, text: '{"key":"ATK-1"}' } }]),
    };
    const port = createPort({ base: 'https://jira.example/jira', fetch: (() => Promise.reject(new Error('not from the service worker'))) as unknown as typeof fetch, viaTab: true, tabs });
    expect(await port({ method: 'GET', path: '/rest/api/2/issue/ATK-1' })).toEqual({ ok: true, status: 200, json: { key: 'ATK-1' }, html: false });
    expect(injected).toEqual([{ tabId: 4, args: ['https://jira.example/jira/rest/api/2/issue/ATK-1', expect.objectContaining({ method: 'GET', credentials: 'same-origin' })] }]);
    expect(await port({ method: 'GET', path: '/rest/api/2/user' })).toMatchObject({ ok: false, error: 'refused_by_guard' });
    expect(injected).toHaveLength(1);
  });

  it('JA-13.2: with no tab of your Jira open, a call is answered no_jira_tab', async () => {
    const port = createPort({ base: 'https://jira.example', fetch: fetch, viaTab: true, tabs: { query: async () => [], executeScript: async () => [] } });
    expect(await port({ method: 'GET', path: '/rest/api/2/myself' })).toMatchObject({ ok: false, error: 'no_jira_tab' });
  });
});
