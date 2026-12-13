// What the tests share: a Jira in memory with two projects, a fetch that reaches it, a fake Chrome,
// and the path of the stand-in for Claude Code.
import { join } from 'node:path';
import { DEFAULT_POLICY, normalise, type Policy } from '../src/policy/policy';
import { createPort, type JiraCall } from '../src/jira/port';
import type { ChromeApi } from '../src/engine/chrome';
import { JiraModel } from './jira_model';

export const JIRA = 'http://jira.test:8080/jira';
export const FAKE_CLAUDE = join(__dirname, 'fixtures', 'fake-claude.mjs');

/**
 * ATK is in scope in the tests; SEC never is. `keys.moved` (ATK-3) was moved to SEC: Jira still
 * finds it by that key, and answers it as an issue of SEC.
 */
export function world() {
  const model = new JiraModel(JIRA);
  model.user('teo', 'Teo Eter');
  model.user('ana', 'Ana Muster');
  model.signedInAs = 'teo';
  model.project('ATK', 'Atlas Kit');
  model.project('SEC', 'Security');
  model.component('ATK', 'Authentication');
  model.component('ATK', 'Editor');
  const bug = model.issue({ project: 'ATK', type: 'Bug', summary: 'Login fails on SSO redirect', description: 'Steps: open the app.' });
  const crash = model.issue({ project: 'ATK', type: 'Bug', summary: 'Crash on save', custom: { customfield_10100: 3, customfield_10200: 'Blue' } });
  const secret = model.issue({ project: 'SEC', type: 'Bug', summary: 'Secret: the vault key leaks' });
  const moved = model.issue({ project: 'ATK', type: 'Task', summary: 'Was ATK, now SEC' });
  model.move(moved, 'SEC');
  model.comment(bug, 'ana', 'Seen on Firefox too.');
  const board = model.board('ATK board', 'ATK');
  const leaky = model.board('Mixed board', 'ATK', ['SEC']);
  const secBoard = model.board('SEC board', 'SEC');
  const sprint = model.sprint(board, 'Sprint 7', 'active');
  const secSprint = model.sprint(secBoard, 'SEC sprint', 'active');
  return { model, keys: { bug, crash, secret, moved }, boards: { board, leaky, secBoard }, sprints: { sprint, secSprint } };
}

/** A fetch that reaches the Jira in memory, as the browser would with your session. */
export function jiraFetch(model: JiraModel, fallback: typeof fetch = fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith(new URL(JIRA).origin)) return fallback(input, init);
    const u = new URL(url);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const answer = model.handle(init?.method ?? 'GET', `${u.pathname}${u.search}`, init?.body ? JSON.parse(String(init.body)) : undefined, headers);
    const body = answer.json === undefined ? (answer.text ?? null) : JSON.stringify(answer.json);
    return new Response(answer.status === 204 ? null : body, { status: answer.status, headers: { 'Content-Type': answer.json === undefined ? 'text/html' : 'application/json' } });
  }) as typeof fetch;
}

export const policyOf = (patch: Partial<Policy> = {}): Policy => normalise({ ...DEFAULT_POLICY, projects: ['ATK'], ...patch });
export const portTo = (model: JiraModel): JiraCall => createPort({ base: JIRA, fetch: jiraFetch(model) });

/** A Chrome with storage in memory, Jira and this computer allowed, and an active tab. */
export function fakeChrome(o: { allowed?: string[]; tabUrl?: string } = {}): ChromeApi & { data: { local: Record<string, unknown>; session: Record<string, unknown> }; tabUrl: string | undefined } {
  const area = (data: Record<string, unknown>) => ({
    get: async (keys: string | string[] | null) => (keys === null ? { ...data } : Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in data).map((k) => [k, structuredClone(data[k])]))),
    set: async (items: Record<string, unknown>) => void Object.assign(data, structuredClone(items)),
    remove: async (keys: string | string[]) => void (Array.isArray(keys) ? keys : [keys]).forEach((k) => delete data[k]),
    clear: async () => void Object.keys(data).forEach((k) => delete data[k]),
  });
  const data = { local: {} as Record<string, unknown>, session: {} as Record<string, unknown> };
  const allowed = o.allowed ?? [`${new URL(JIRA).origin}/*`, 'http://127.0.0.1/*'];
  const chrome = {
    data,
    tabUrl: o.tabUrl,
    storage: { local: area(data.local), session: area(data.session) },
    permissions: { contains: async (p: { origins: string[] }) => p.origins.every((x) => allowed.includes(x)) },
    tabs: { query: async () => (chrome.tabs && chrome.tabUrl ? [{ id: 1, url: chrome.tabUrl }] : []) },
  };
  return chrome;
}
