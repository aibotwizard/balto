// What Setup and Access read of Jira for you, not for Claude (JA-01): who you are, the projects and
// boards you can see, the custom fields. Through the port, so through the guard.
import { paths } from './guard';
import type { JiraCall } from './port';

const { API, AGILE } = paths;
type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const s = (v: unknown): string => (typeof v === 'string' ? v : '');

export type SetupError = 'not_signed_in' | 'not_jira' | 'unreachable' | 'refused';
export type Got<T> = { ok: true; value: T } | { ok: false; error: SetupError; say: string };

async function get(jira: JiraCall, path: string, query?: Record<string, string>): Promise<Got<unknown>> {
  const answer = await jira({ method: 'GET', path, ...(query ? { query } : {}) });
  if (!answer.ok) return { ok: false, error: answer.error === 'unreachable' ? 'unreachable' : 'refused', say: answer.say };
  if (answer.status === 401 || answer.html) return { ok: false, error: 'not_signed_in', say: 'Sign in to Jira in a tab, then check again.' };
  if (answer.status === 404) return { ok: false, error: 'not_jira', say: 'This address does not answer as Jira does. Check the address and its context path, such as /jira.' };
  if (answer.status >= 400) return { ok: false, error: 'refused', say: `Jira answered ${answer.status}.` };
  return { ok: true, value: answer.json };
}

/** JA-01.3: who you are in Jira. */
export async function myself(jira: JiraCall): Promise<Got<{ name: string; displayName: string }>> {
  const got = await get(jira, `${API}/myself`);
  if (!got.ok) return got;
  const me = obj(got.value);
  return s(me.name) ? { ok: true, value: { name: s(me.name), displayName: s(me.displayName) || s(me.name) } } : { ok: false, error: 'not_jira', say: 'This address does not answer as Jira does.' };
}

/** JA-01.4: the projects Jira lists for you. */
export async function projects(jira: JiraCall): Promise<Got<{ key: string; name: string }[]>> {
  const got = await get(jira, `${API}/project`);
  return got.ok ? { ok: true, value: arr(got.value).map(obj).map((p) => ({ key: s(p.key), name: s(p.name) })).filter((p) => p.key) } : got;
}

/** The boards Jira lists for you, up to 500. */
export async function boards(jira: JiraCall): Promise<Got<{ id: number; name: string; project: string | null }[]>> {
  const all: { id: number; name: string; project: string | null }[] = [];
  for (let startAt = 0; startAt < 500; startAt += 50) {
    const got = await get(jira, `${AGILE}/board`, { startAt: String(startAt), maxResults: '50' });
    if (!got.ok) return all.length ? { ok: true, value: all } : got;
    const values = arr(obj(got.value).values).map(obj);
    for (const b of values) if (typeof b.id === 'number') all.push({ id: b.id, name: s(b.name), project: s(obj(b.location).projectKey) || null });
    if (obj(got.value).isLast !== false || values.length === 0) break;
  }
  return { ok: true, value: all };
}

/** The custom fields, by id and name. */
export async function customFields(jira: JiraCall): Promise<Got<{ id: string; name: string }[]>> {
  const got = await get(jira, `${API}/field`);
  return got.ok ? { ok: true, value: arr(got.value).map(obj).filter((f) => f.custom === true && /^customfield_\d+$/.test(s(f.id))).map((f) => ({ id: s(f.id), name: s(f.name) })) } : got;
}
