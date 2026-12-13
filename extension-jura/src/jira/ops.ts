// What each operation asks of Jira (product, section 3.1). `prepare` makes the reads that come before
// a decision: the scope, judged on what Jira answers (JR-5), and the card's "before" (JA-08.7).
// `execute` makes the request and shapes the answer (JA-05.6). Both reach Jira only through the
// port, so through the guard.
import { boardInScope, projectInScope, type Policy } from '../policy/policy';
import { paths, refusal, type JiraRequest } from './guard';
import { scoped } from './jql';
import type { JiraCall } from './port';
import * as shape from './shape';

const { API, AGILE } = paths;

export type Refused = { ok: false; error: string; say: string };
export type Preview = {
  /** The operation in words. */
  title: string;
  issue: { key: string; summary: string } | null;
  /** A field before and after; `before` null when there is none (creating). */
  lines: { label: string; before: string | null; after: string }[];
  /** A text that goes whole: a comment. */
  text: { label: string; value: string } | null;
  /** "Any other request": the whole request. */
  request: { method: string; path: string; query: string; body: string | null } | null;
};
export type Prepared = Refused | { ok: true; preview: Preview | null; state?: unknown };
/** `keys` and `fields` are for the log: issue keys and field names, never a value. */
export type Done = Refused | { ok: true; value: unknown; note: string; keys: string[]; fields: string[] };
export type Ctx = { policy: Policy; jira: JiraCall };
type Args = Record<string, unknown>;
type Op = { prepare?(a: Args, ctx: Ctx): Promise<Prepared>; execute(a: Args, ctx: Ctx, state: unknown): Promise<Done> };
type Json = Record<string, unknown>;

const obj = (v: unknown): Json => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const s = (v: unknown): string => (typeof v === 'string' ? v : '');
const refuse = (error: string, say: string): Refused => ({ ok: false, error, say });
const projectsWords = (p: Policy): string => (p.projects === 'all' ? 'all' : p.projects.join(', ') || 'none');
const outOfScope = (ctx: Ctx, what: string): Refused => refuse('out_of_scope', `${what} is outside the projects you may use (${projectsWords(ctx.policy)}).`);

/** A request to Jira, and what its answer means: Jira's JSON, or a refusal Claude can read (JA-05.8). */
async function ask(ctx: Ctx, request: JiraRequest, any = false): Promise<Refused | { ok: true; status: number; json: unknown }> {
  const answer = await ctx.jira(request, any);
  if (!answer.ok) return refuse(answer.error, answer.say);
  if (answer.status === 401 || answer.html) return refuse('not_signed_in', 'Jira asks the user to sign in. Say so and stop.');
  if (answer.status >= 400) {
    const body = obj(answer.json);
    const said = [...arr(body.errorMessages).map(s), ...Object.entries(obj(body.errors)).map(([k, v]) => `${k}: ${s(v)}`)].filter(Boolean).join(' ').slice(0, 1000);
    return refuse('jira_refused', `Jira answered ${answer.status}${said ? `: ${said}` : '.'}`);
  }
  return { ok: true, status: answer.status, json: answer.json };
}

/** One issue, read with `fields`, and in scope by the project Jira answers (JA-05.4). */
async function readIssue(ctx: Ctx, key: string, fields: string[]): Promise<Refused | { ok: true; raw: Json }> {
  const got = await ask(ctx, { method: 'GET', path: `${API}/issue/${key}`, query: { fields: [...new Set(['project', 'summary', ...fields])].join(',') } });
  if (!got.ok) return got;
  const project = shape.projectOf(got.json);
  if (!project || !projectInScope(ctx.policy, project)) return outOfScope(ctx, key);
  return { ok: true, raw: obj(got.json) };
}

/** Several issues, each in scope (moving, ranking, linking). Found with one search. */
async function readMany(ctx: Ctx, keys: string[]): Promise<Refused | { ok: true; issues: Json[] }> {
  const unique = [...new Set(keys)];
  const got = await ask(ctx, { method: 'POST', path: `${API}/search`, body: { jql: `key in (${unique.map((k) => `"${k}"`).join(', ')})`, maxResults: 50, fields: ['project', 'summary', 'status'] } });
  if (!got.ok) return got;
  const issues = arr(obj(got.json).issues).map(obj);
  if (issues.length !== unique.length) return refuse('jira_refused', 'Jira did not find every issue named.');
  const outside = issues.find((i) => !projectInScope(ctx.policy, shape.projectOf(i) ?? ''));
  if (outside) return outOfScope(ctx, 'One of the issues');
  return { ok: true, issues };
}

const summaryOf = (raw: Json): { key: string; summary: string } => ({ key: s(raw.key), summary: s(obj(raw.fields).summary) });
const preview = (title: string, rest: Partial<Preview> = {}): Preview => ({ title, issue: null, lines: [], text: null, request: null, ...rest });
const done = (value: unknown, keys: string[], fields: string[] = [], note = ''): Done => ({ ok: true, value, note, keys, fields });
const page = (a: Args): { startAt: string; maxResults: string } => ({ startAt: String(a.startAt ?? 0), maxResults: String(a.maxResults ?? 50) });

/** The custom fields named that the policy does not allow. */
function notAllowedFields(ctx: Ctx, custom: unknown): string[] {
  return Object.keys(obj(custom)).filter((id) => !ctx.policy.fields.includes(id));
}

/** The fields of an edit or a create, as Jira takes them. */
function jiraFields(fields: Json): Json {
  const out: Json = {};
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'custom') Object.assign(out, obj(v));
    else if (k === 'components' || k === 'fixVersions') out[k] = arr(v).map((name) => ({ name }));
    else if (k === 'priority') out[k] = { name: v };
    else if (k === 'assignee') out[k] = { name: v };
    else if (k === 'parent') out[k] = { key: v };
    else out[k] = v;
  }
  return out;
}

const FIELD_WORDS: Record<string, string> = { summary: 'Summary', description: 'Description', labels: 'Labels', components: 'Components', fixVersions: 'Fix versions', priority: 'Priority', duedate: 'Due date', type: 'Type', assignee: 'Assignee', parent: 'Parent', project: 'Project' };
const words = (field: string): string => FIELD_WORDS[field] ?? field;
const show = (v: unknown): string => (v === null || v === undefined || v === '' ? 'none' : Array.isArray(v) ? v.join(', ') || 'none' : String(v));

/** The board of a sprint, for its scope. */
async function sprintBoard(ctx: Ctx, sprint: number): Promise<Refused | { ok: true; board: number; name: string }> {
  const got = await ask(ctx, { method: 'GET', path: `${AGILE}/sprint/${sprint}` });
  if (!got.ok) return got;
  const board = obj(got.json).originBoardId;
  if (typeof board !== 'number' || !boardInScope(ctx.policy, board)) return refuse('out_of_scope', `Sprint ${sprint} belongs to a board outside the boards you may use.`);
  return { ok: true, board, name: s(obj(got.json).name) };
}

/** Issues of a list answer, those out of scope dropped (JA-05.3, JA-05.5). Jira's total is not passed on. */
function inScope(ctx: Ctx, json: unknown, asked: number): Json {
  const all = arr(obj(json).issues);
  const issues = all.filter((i) => projectInScope(ctx.policy, shape.projectOf(i) ?? '')).map(shape.listed);
  return shape.fit({ issues, more: all.length >= asked });
}

export const OPS: Record<string, Op> = {
  // ---------------------------------------------------------------- read
  search: {
    async prepare(a, ctx) {
      const q = scoped(ctx.policy.projects, s(a.jql));
      return q.ok ? { ok: true, preview: null, state: q.jql } : refuse(ctx.policy.projects !== 'all' && ctx.policy.projects.length === 0 ? 'out_of_scope' : 'bad_arguments', q.why);
    },
    async execute(a, ctx, jql) {
      const max = Number(a.maxResults ?? 50);
      const got = await ask(ctx, { method: 'POST', path: `${API}/search`, body: { jql, startAt: Number(a.startAt ?? 0), maxResults: max, fields: shape.LIST_FIELDS } });
      if (!got.ok) return got;
      const value = inScope(ctx, got.json, max);
      const n = arr(value.issues).length;
      return done(value, arr(value.issues).map((i) => s(obj(i).key)).slice(0, 50), [], `${n} issue${n === 1 ? '' : 's'}`);
    },
  },
  get_issue: {
    async execute(a, ctx) {
      const got = await readIssue(ctx, s(a.key), [...shape.ISSUE_FIELDS, ...ctx.policy.fields]);
      return got.ok ? done(shape.issue(got.raw, ctx.policy.fields), [s(got.raw.key)]) : got;
    },
  },
  list_comments: {
    async execute(a, ctx) {
      const issue = await readIssue(ctx, s(a.key), []);
      if (!issue.ok) return issue;
      const got = await ask(ctx, { method: 'GET', path: `${API}/issue/${s(a.key)}/comment`, query: page(a) });
      if (!got.ok) return got;
      const comments = arr(obj(got.json).comments).map(shape.comment);
      return done(shape.fit({ key: s(a.key), comments, total: obj(got.json).total ?? comments.length }, 'comments'), [s(a.key)], [], `${comments.length} comment${comments.length === 1 ? '' : 's'}`);
    },
  },
  list_transitions: {
    async execute(a, ctx) {
      const issue = await readIssue(ctx, s(a.key), ['status']);
      if (!issue.ok) return issue;
      const got = await ask(ctx, { method: 'GET', path: `${API}/issue/${s(a.key)}/transitions` });
      if (!got.ok) return got;
      const transitions = arr(obj(got.json).transitions).map((t) => ({ id: s(obj(t).id), name: s(obj(t).name), to: s(obj(obj(t).to).name) }));
      return done({ key: s(a.key), status: s(obj(obj(issue.raw.fields).status).name), transitions }, [s(a.key)]);
    },
  },
  project_fields: {
    async prepare(a, ctx) {
      return projectInScope(ctx.policy, s(a.project)) ? { ok: true, preview: null } : outOfScope(ctx, `Project ${s(a.project)}`);
    },
    async execute(a, ctx) {
      const type = s(a.issueType);
      const got = await ask(ctx, { method: 'GET', path: `${API}/issue/createmeta/${s(a.project)}/issuetypes${type ? `/${type}` : ''}` });
      if (!got.ok) return got;
      const values = arr(obj(got.json).values).map(obj);
      if (!type) return done({ project: s(a.project), issueTypes: values.map((v) => ({ id: s(v.id), name: s(v.name), subtask: v.subtask === true })) }, []);
      const fields = values
        .filter((v) => !s(v.fieldId).startsWith('customfield_') || ctx.policy.fields.includes(s(v.fieldId)))
        .map((v) => ({ id: s(v.fieldId), name: s(v.name), required: v.required === true }));
      return done({ project: s(a.project), issueType: type, fields }, []);
    },
  },
  list_boards: {
    async prepare(_a, ctx) {
      return ctx.policy.boards !== 'all' && ctx.policy.boards.length === 0 ? refuse('out_of_scope', 'No board is in scope. The user can choose boards under Access.') : { ok: true, preview: null };
    },
    async execute(_a, ctx) {
      const boards: Json[] = [];
      for (let startAt = 0, pages = 0; pages < 10; pages += 1, startAt += 50) {
        const got = await ask(ctx, { method: 'GET', path: `${AGILE}/board`, query: { startAt: String(startAt), maxResults: '50' } });
        if (!got.ok) return got;
        const values = arr(obj(got.json).values).map(obj);
        for (const b of values) if (typeof b.id === 'number' && boardInScope(ctx.policy, b.id)) boards.push({ id: b.id, name: s(b.name), type: s(b.type), project: s(obj(b.location).projectKey) || null });
        if (obj(got.json).isLast !== false || values.length === 0) break;
      }
      return done({ boards }, [], [], `${boards.length} board${boards.length === 1 ? '' : 's'}`);
    },
  },
  list_sprints: {
    async prepare(a, ctx) {
      return boardInScope(ctx.policy, Number(a.board)) ? { ok: true, preview: null } : refuse('out_of_scope', `Board ${String(a.board)} is outside the boards you may use.`);
    },
    async execute(a, ctx) {
      const got = await ask(ctx, { method: 'GET', path: `${AGILE}/board/${Number(a.board)}/sprint`, query: a.state ? { state: s(a.state) } : {} });
      if (!got.ok) return got;
      const sprints = arr(obj(got.json).values).map(obj).map((v) => ({ id: v.id, name: s(v.name), state: s(v.state), startDate: v.startDate ?? null, endDate: v.endDate ?? null, goal: v.goal ?? null }));
      return done({ board: a.board, sprints }, []);
    },
  },
  board_issues: {
    async prepare(a, ctx) {
      if (!boardInScope(ctx.policy, Number(a.board))) return refuse('out_of_scope', `Board ${String(a.board)} is outside the boards you may use.`);
      if ((a.where ?? 'board') === 'sprint') {
        if (typeof a.sprint !== 'number') return refuse('bad_arguments', 'arguments.sprint is required when where is sprint');
        const sprint = await sprintBoard(ctx, a.sprint);
        if (!sprint.ok) return sprint;
      }
      return { ok: true, preview: null };
    },
    async execute(a, ctx) {
      const board = Number(a.board);
      const where = s(a.where) || 'board';
      const path = where === 'backlog' ? `${AGILE}/board/${board}/backlog` : where === 'sprint' ? `${AGILE}/board/${board}/sprint/${Number(a.sprint)}/issue` : `${AGILE}/board/${board}/issue`;
      const max = Number(a.maxResults ?? 50);
      const got = await ask(ctx, { method: 'GET', path, query: { ...page(a), fields: shape.LIST_FIELDS.join(',') } });
      if (!got.ok) return got;
      const value = inScope(ctx, got.json, max);
      const n = arr(value.issues).length;
      return done(value, [], [], `${n} issue${n === 1 ? '' : 's'}`);
    },
  },
  assignable: {
    async execute(a, ctx) {
      const issue = await readIssue(ctx, s(a.key), []);
      if (!issue.ok) return issue;
      const got = await ask(ctx, { method: 'GET', path: `${API}/user/assignable/search`, query: { issueKey: s(a.key), username: s(a.query), maxResults: '50' } });
      if (!got.ok) return got;
      return done({ key: s(a.key), people: arr(got.json).map(obj).map((p) => ({ name: s(p.name), displayName: s(p.displayName) })) }, [s(a.key)]);
    },
  },

  // ---------------------------------------------------------------- change
  add_comment: {
    async prepare(a, ctx) {
      const issue = await readIssue(ctx, s(a.key), []);
      return issue.ok ? { ok: true, preview: preview('Add a comment', { issue: summaryOf(issue.raw), text: { label: 'Comment', value: s(a.body) } }) } : issue;
    },
    async execute(a, ctx) {
      const got = await ask(ctx, { method: 'POST', path: `${API}/issue/${s(a.key)}/comment`, body: { body: s(a.body) } });
      return got.ok ? done({ key: s(a.key), comment: s(obj(got.json).id) }, [s(a.key)], ['comment']) : got;
    },
  },
  edit_comment: {
    async prepare(a, ctx) {
      const issue = await readIssue(ctx, s(a.key), []);
      if (!issue.ok) return issue;
      const got = await ask(ctx, { method: 'GET', path: `${API}/issue/${s(a.key)}/comment/${s(a.id)}` });
      if (!got.ok) return got;
      return { ok: true, preview: preview('Edit a comment', { issue: summaryOf(issue.raw), lines: [{ label: 'Comment', before: s(obj(got.json).body), after: s(a.body) }] }) };
    },
    async execute(a, ctx) {
      const got = await ask(ctx, { method: 'PUT', path: `${API}/issue/${s(a.key)}/comment/${s(a.id)}`, body: { body: s(a.body) } });
      return got.ok ? done({ key: s(a.key), comment: s(a.id) }, [s(a.key)], ['comment']) : got;
    },
  },
  edit_issue: {
    async prepare(a, ctx) {
      const fields = obj(a.fields);
      const names = Object.keys(fields).filter((k) => k !== 'custom');
      const custom = Object.keys(obj(fields.custom));
      if (names.length + custom.length === 0) return refuse('bad_arguments', 'arguments.fields names no field to set.');
      const wrong = notAllowedFields(ctx, fields.custom);
      if (wrong.length > 0) return refuse('field_not_allowed', `${wrong.join(', ')} ${wrong.length === 1 ? 'is' : 'are'} not among the custom fields the user lets you edit.`);
      const issue = await readIssue(ctx, s(a.key), [...names, ...custom]);
      if (!issue.ok) return issue;
      const now = obj(issue.raw.fields);
      const lines = [
        ...names.map((f) => ({ label: words(f), before: shape.plain(f, now[f]), after: show(fields[f]) })),
        ...custom.map((id) => ({ label: id, before: shape.plain(id, now[id]), after: show(obj(fields.custom)[id]) })),
      ];
      return { ok: true, preview: preview("Edit an issue's fields", { issue: summaryOf(issue.raw), lines }) };
    },
    async execute(a, ctx) {
      const fields = obj(a.fields);
      const got = await ask(ctx, { method: 'PUT', path: `${API}/issue/${s(a.key)}`, body: { fields: jiraFields(fields) } });
      const names = [...Object.keys(fields).filter((k) => k !== 'custom'), ...Object.keys(obj(fields.custom))];
      return got.ok ? done({ key: s(a.key), changed: names }, [s(a.key)], names) : got;
    },
  },
  transition: {
    async prepare(a, ctx) {
      const issue = await readIssue(ctx, s(a.key), ['status']);
      if (!issue.ok) return issue;
      const got = await ask(ctx, { method: 'GET', path: `${API}/issue/${s(a.key)}/transitions` });
      if (!got.ok) return got;
      const all = arr(obj(got.json).transitions).map(obj);
      const to = s(a.to).toLowerCase();
      const found = all.find((t) => s(t.id) === s(a.to)) ?? all.find((t) => s(t.name).toLowerCase() === to) ?? all.find((t) => s(obj(t.to).name).toLowerCase() === to);
      const from = s(obj(obj(issue.raw.fields).status).name);
      if (!found) return refuse('bad_arguments', `${s(a.key)} cannot go to "${s(a.to)}" from ${from}. Possible: ${all.map((t) => `${s(t.name)} (to ${s(obj(t.to).name)})`).join(', ') || 'none'}.`);
      const lines = [{ label: 'Status', before: from, after: s(obj(found.to).name) }, ...(a.resolution ? [{ label: 'Resolution', before: null, after: s(a.resolution) }] : [])];
      return { ok: true, preview: preview('Move an issue through its workflow', { issue: summaryOf(issue.raw), lines }), state: { id: s(found.id), to: s(obj(found.to).name) } };
    },
    async execute(a, ctx, state) {
      const t = obj(state);
      const got = await ask(ctx, { method: 'POST', path: `${API}/issue/${s(a.key)}/transitions`, body: { transition: { id: s(t.id) }, ...(a.resolution ? { fields: { resolution: { name: s(a.resolution) } } } : {}) } });
      return got.ok ? done({ key: s(a.key), status: s(t.to) }, [s(a.key)], ['status']) : got;
    },
  },
  assign: {
    async prepare(a, ctx) {
      const issue = await readIssue(ctx, s(a.key), ['assignee']);
      if (!issue.ok) return issue;
      return { ok: true, preview: preview('Assign an issue', { issue: summaryOf(issue.raw), lines: [{ label: 'Assignee', before: shape.plain('assignee', obj(issue.raw.fields).assignee), after: a.user === null ? 'Unassigned' : s(a.user) }] }) };
    },
    async execute(a, ctx) {
      const got = await ask(ctx, { method: 'PUT', path: `${API}/issue/${s(a.key)}/assignee`, body: { name: a.user === null ? null : s(a.user) } });
      return got.ok ? done({ key: s(a.key), assignee: a.user ?? null }, [s(a.key)], ['assignee']) : got;
    },
  },
  create_issue: {
    async prepare(a, ctx) {
      if (!projectInScope(ctx.policy, s(a.project))) return outOfScope(ctx, `Project ${s(a.project)}`);
      const wrong = notAllowedFields(ctx, a.custom);
      if (wrong.length > 0) return refuse('field_not_allowed', `${wrong.join(', ')} ${wrong.length === 1 ? 'is' : 'are'} not among the custom fields the user lets you set.`);
      if (a.parent) {
        const parent = await readIssue(ctx, s(a.parent), []);
        if (!parent.ok) return parent;
      }
      const lines = Object.entries(a)
        .filter(([k]) => k !== 'custom')
        .map(([k, v]) => ({ label: words(k), before: null, after: show(v) }))
        .concat(Object.entries(obj(a.custom)).map(([k, v]) => ({ label: k, before: null, after: show(v) })));
      return { ok: true, preview: preview('Create an issue', { lines }) };
    },
    async execute(a, ctx) {
      const { project, type, custom, ...rest } = a;
      const got = await ask(ctx, { method: 'POST', path: `${API}/issue`, body: { fields: { project: { key: project }, issuetype: { name: type }, ...jiraFields({ ...rest, custom }) } } });
      if (!got.ok) return got;
      const key = s(obj(got.json).key);
      return done({ key }, [key], Object.keys(rest), key);
    },
  },
  link: {
    async prepare(a, ctx) {
      const both = await readMany(ctx, [s(a.inward), s(a.outward)]);
      if (!both.ok) return both;
      return { ok: true, preview: preview('Link two issues', { lines: [{ label: 'Link', before: null, after: `${s(a.inward)} · ${s(a.type)} · ${s(a.outward)}` }] }) };
    },
    async execute(a, ctx) {
      const got = await ask(ctx, { method: 'POST', path: `${API}/issueLink`, body: { type: { name: s(a.type) }, inwardIssue: { key: s(a.inward) }, outwardIssue: { key: s(a.outward) } } });
      return got.ok ? done({ linked: [s(a.inward), s(a.outward)], type: s(a.type) }, [s(a.inward), s(a.outward)], ['link']) : got;
    },
  },
  add_worklog: {
    async prepare(a, ctx) {
      const issue = await readIssue(ctx, s(a.key), []);
      if (!issue.ok) return issue;
      const lines = [{ label: 'Time spent', before: null, after: s(a.timeSpent) }, ...(a.started ? [{ label: 'Started', before: null, after: s(a.started) }] : [])];
      return { ok: true, preview: preview('Log work', { issue: summaryOf(issue.raw), lines, text: a.comment ? { label: 'Comment', value: s(a.comment) } : null }) };
    },
    async execute(a, ctx) {
      const got = await ask(ctx, { method: 'POST', path: `${API}/issue/${s(a.key)}/worklog`, body: { timeSpent: s(a.timeSpent), ...(a.started ? { started: s(a.started) } : {}), ...(a.comment ? { comment: s(a.comment) } : {}) } });
      return got.ok ? done({ key: s(a.key), logged: s(a.timeSpent) }, [s(a.key)], ['worklog']) : got;
    },
  },
  move_to_sprint: {
    async prepare(a, ctx) {
      const keys = arr(a.issues).map(s);
      const many = await readMany(ctx, keys);
      if (!many.ok) return many;
      let where = 'Backlog';
      if (a.sprint !== null) {
        const sprint = await sprintBoard(ctx, Number(a.sprint));
        if (!sprint.ok) return sprint;
        where = `Sprint ${sprint.name || a.sprint}`;
      }
      return { ok: true, preview: preview('Move issues to a sprint or the backlog', { lines: [{ label: 'Issues', before: null, after: keys.join(', ') }, { label: 'To', before: null, after: where }] }) };
    },
    async execute(a, ctx) {
      const issues = arr(a.issues).map(s);
      const got = a.sprint === null ? await ask(ctx, { method: 'POST', path: `${AGILE}/backlog/issue`, body: { issues } }) : await ask(ctx, { method: 'POST', path: `${AGILE}/sprint/${Number(a.sprint)}/issue`, body: { issues } });
      return got.ok ? done({ moved: issues, sprint: a.sprint }, issues, ['sprint']) : got;
    },
  },
  rank: {
    async prepare(a, ctx) {
      if ((a.before === undefined) === (a.after === undefined)) return refuse('bad_arguments', 'Give exactly one of arguments.before and arguments.after.');
      const anchor = s(a.before ?? a.after);
      const keys = arr(a.issues).map(s);
      const many = await readMany(ctx, [...keys, anchor]);
      if (!many.ok) return many;
      return { ok: true, preview: preview('Rank issues', { lines: [{ label: 'Issues', before: null, after: keys.join(', ') }, { label: a.before ? 'Before' : 'After', before: null, after: anchor }] }) };
    },
    async execute(a, ctx) {
      const issues = arr(a.issues).map(s);
      const got = await ask(ctx, { method: 'PUT', path: `${AGILE}/issue/rank`, body: { issues, ...(a.before ? { rankBeforeIssue: s(a.before) } : { rankAfterIssue: s(a.after) }) } });
      return got.ok ? done({ ranked: issues }, issues, ['rank']) : got;
    },
  },

  // ---------------------------------------------------------------- ask only
  delete_comment: {
    async prepare(a, ctx) {
      const issue = await readIssue(ctx, s(a.key), []);
      if (!issue.ok) return issue;
      const got = await ask(ctx, { method: 'GET', path: `${API}/issue/${s(a.key)}/comment/${s(a.id)}` });
      if (!got.ok) return got;
      return { ok: true, preview: preview('Delete a comment', { issue: summaryOf(issue.raw), text: { label: 'The comment that will be deleted', value: s(obj(got.json).body) } }) };
    },
    async execute(a, ctx) {
      const got = await ask(ctx, { method: 'DELETE', path: `${API}/issue/${s(a.key)}/comment/${s(a.id)}` });
      return got.ok ? done({ key: s(a.key), deleted: s(a.id) }, [s(a.key)], ['comment']) : got;
    },
  },
  delete_link: {
    async prepare(a, ctx) {
      const got = await ask(ctx, { method: 'GET', path: `${API}/issueLink/${s(a.id)}` });
      if (!got.ok) return got;
      const link = obj(got.json);
      const inward = s(obj(link.inwardIssue).key);
      const outward = s(obj(link.outwardIssue).key);
      const both = await readMany(ctx, [inward, outward]);
      if (!both.ok) return both;
      return { ok: true, preview: preview('Delete a link', { lines: [{ label: 'Link', before: `${inward} · ${s(obj(link.type).name)} · ${outward}`, after: 'deleted' }] }), state: [inward, outward] };
    },
    async execute(a, ctx, state) {
      const got = await ask(ctx, { method: 'DELETE', path: `${API}/issueLink/${s(a.id)}` });
      return got.ok ? done({ deleted: s(a.id) }, arr(state).map(s), ['link']) : got;
    },
  },
  delete_issue: {
    async prepare(a, ctx) {
      const issue = await readIssue(ctx, s(a.key), ['subtasks']);
      if (!issue.ok) return issue;
      const subtasks = arr(obj(issue.raw.fields).subtasks).length;
      return { ok: true, preview: preview('Delete an issue', { issue: summaryOf(issue.raw), lines: [{ label: 'Issue', before: s(issue.raw.key), after: 'deleted' }, ...(subtasks ? [{ label: 'Subtasks', before: String(subtasks), after: 'kept: Jira refuses to delete an issue with subtasks' }] : [])] }) };
    },
    async execute(a, ctx) {
      const got = await ask(ctx, { method: 'DELETE', path: `${API}/issue/${s(a.key)}`, query: { deleteSubtasks: 'false' } });
      return got.ok ? done({ deleted: s(a.key) }, [s(a.key)], ['issue']) : got;
    },
  },
  request: {
    async prepare(a) {
      const body = a.body === undefined ? null : JSON.stringify(a.body, null, 2);
      if (body && body.length > 100_000) return refuse('bad_arguments', 'The body is too long.');
      const req = requestOf(a);
      // JA-12.2, JA-12.3: refused before anyone is asked.
      const why = refusal(req, true);
      if (why) return refuse('refused_by_guard', why);
      return { ok: true, preview: preview('Any other request', { request: { method: req.method, path: req.path, query: new URLSearchParams(req.query ?? {}).toString(), body } }) };
    },
    async execute(a, ctx) {
      const req = requestOf(a);
      const answer = await ctx.jira(req, true);
      if (!answer.ok) return refuse(answer.error, answer.say);
      if (answer.status === 401 || answer.html) return refuse('not_signed_in', 'Jira asks the user to sign in. Say so and stop.');
      const text = answer.json === null ? '' : JSON.stringify(answer.json);
      // JA-12.4: passed on as Jira gave it, cut.
      const value = text.length > shape.ANSWER_MAX ? { status: answer.status, cut: true, body: text.slice(0, shape.ANSWER_MAX) } : { status: answer.status, body: answer.json };
      return answer.status >= 400 ? refuse('jira_refused', `Jira answered ${answer.status}: ${text.slice(0, 1000)}`) : done(value, [], [], `${answer.status}`);
    },
  },
};

function requestOf(a: Args): JiraRequest {
  return { method: s(a.method) as JiraRequest['method'], path: s(a.path), query: Object.fromEntries(Object.entries(obj(a.query)).map(([k, v]) => [k, s(v)])), ...(a.body === undefined ? {} : { body: a.body }) };
}
