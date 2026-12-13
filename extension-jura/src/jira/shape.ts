// Jira's answers as Claude gets them (JA-05.6): a fixed set of an issue's fields and the custom
// fields of the policy; nothing else of Jira's answer. Pure.

export const ANSWER_MAX = 60_000;
export const ISSUES_MAX = 50;
const TEXT_CUT = 20_000;

/** The fields an issue is read with. */
export const ISSUE_FIELDS = ['summary', 'description', 'issuetype', 'status', 'resolution', 'priority', 'labels', 'components', 'fixVersions', 'assignee', 'reporter', 'project', 'parent', 'issuelinks', 'subtasks', 'created', 'updated', 'duedate'];
/** The fields of an issue in a list: fewer. */
export const LIST_FIELDS = ['summary', 'issuetype', 'status', 'priority', 'assignee', 'labels', 'components', 'project', 'updated'];

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const name = (v: unknown): string | null => str(obj(v).name);
const names = (v: unknown): string[] => arr(v).map(name).filter((n): n is string => n !== null);
const person = (v: unknown): { name: string; displayName: string } | null => {
  const p = obj(v);
  return typeof p.name === 'string' ? { name: p.name, displayName: str(p.displayName) ?? p.name } : null;
};
const cut = (text: string | null): string | null => (text && text.length > TEXT_CUT ? `${text.slice(0, TEXT_CUT)}… (cut by Jura)` : text);

/** The project key of an issue as Jira answered it, or null when the answer has none. */
export const projectOf = (issue: unknown): string | null => str(obj(obj(obj(issue).fields).project).key);
export const keyOf = (issue: unknown): string | null => str(obj(issue).key);

const linked = (l: unknown) => {
  const link = obj(l);
  const type = obj(link.type);
  const inward = link.inwardIssue ? obj(link.inwardIssue) : null;
  const outward = link.outwardIssue ? obj(link.outwardIssue) : null;
  const other = inward ?? outward;
  return { id: str(link.id), type: str(type.name), relation: inward ? str(type.inward) : str(type.outward), issue: str(other?.key), status: name(obj(other?.fields).status) };
};

/** One issue, whole: the fixed fields and the custom fields named. */
export function issue(raw: unknown, custom: string[]): Json {
  const i = obj(raw);
  const f = obj(i.fields);
  const parent = f.parent ? obj(f.parent) : null;
  const shaped: Json = {
    key: str(i.key),
    project: str(obj(f.project).key),
    summary: str(f.summary),
    description: cut(str(f.description)),
    type: name(f.issuetype),
    status: name(f.status),
    resolution: name(f.resolution),
    priority: name(f.priority),
    labels: arr(f.labels).filter((l): l is string => typeof l === 'string'),
    components: names(f.components),
    fixVersions: names(f.fixVersions),
    assignee: person(f.assignee),
    reporter: person(f.reporter),
    parent: parent ? { key: str(parent.key), summary: str(obj(parent.fields).summary) } : null,
    links: arr(f.issuelinks).map(linked),
    subtasks: arr(f.subtasks).map((s) => ({ key: str(obj(s).key), summary: str(obj(obj(s).fields).summary), status: name(obj(obj(s).fields).status) })),
    created: str(f.created),
    updated: str(f.updated),
    duedate: str(f.duedate),
  };
  if (custom.length > 0) shaped.custom = Object.fromEntries(custom.map((id) => [id, simple(f[id])]));
  return shaped;
}

/** An issue in a list. */
export function listed(raw: unknown): Json {
  const i = obj(raw);
  const f = obj(i.fields);
  return { key: str(i.key), project: str(obj(f.project).key), summary: str(f.summary), type: name(f.issuetype), status: name(f.status), priority: name(f.priority), assignee: person(f.assignee)?.name ?? null, labels: arr(f.labels), components: names(f.components), updated: str(f.updated) };
}

/** A custom field's value made plain: text, number, a name, or a list of them. */
function simple(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return cut(v);
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.slice(0, 50).map(simple);
  const o = obj(v);
  return str(o.value) ?? str(o.name) ?? str(o.displayName) ?? str(o.key) ?? null;
}

export function comment(raw: unknown): Json {
  const c = obj(raw);
  return { id: str(c.id), author: person(c.author), created: str(c.created), updated: str(c.updated), body: cut(str(c.body)) };
}

/** A value for a card's line: a field as you would read it in Jira. */
export function plain(field: string, raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return 'none';
  if (field === 'labels' && Array.isArray(raw)) return raw.length ? raw.join(', ') : 'none';
  if ((field === 'components' || field === 'fixVersions') && Array.isArray(raw)) return raw.length ? names(raw).join(', ') : 'none';
  if (field === 'assignee') return person(raw)?.displayName ?? 'Unassigned';
  if (typeof raw === 'object') return String(simple(raw) ?? 'none');
  return String(raw);
}

/**
 * The answer cut to fit (JA-05.6): at most 50 issues, and at most 60 000 characters, with `cut: true`
 * when anything was left out.
 */
export function fit(value: Json, list = 'issues'): Json {
  let items = arr(value[list]);
  let cutAny = false;
  if (items.length > ISSUES_MAX) {
    items = items.slice(0, ISSUES_MAX);
    cutAny = true;
  }
  let out: Json = { ...value, ...(Array.isArray(value[list]) ? { [list]: items } : {}) };
  while (JSON.stringify(out).length > ANSWER_MAX && items.length > 1) {
    items = items.slice(0, Math.max(1, Math.floor(items.length * 0.7)));
    cutAny = true;
    out = { ...value, [list]: items };
  }
  if (JSON.stringify(out).length > ANSWER_MAX) return { cut: true, note: 'The answer was too long to pass on, even cut. Ask for less.' };
  return cutAny ? { ...out, cut: true } : out;
}
