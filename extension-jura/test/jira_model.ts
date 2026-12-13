// Jira Data Center in memory (test only).
//
// Answers the REST API v2 and the Jira Software agile 1.0 API with the JSON
// shapes of Jira Data Center 9.x, for the parts the gate and its tests use.
// Unit tests call `handle()`; the end-to-end tests reach the same model over
// HTTP through e2e/jira-stub/server.ts.

import {
  JqlError,
  clausesOf,
  matches,
  parseQuery,
  sortIssues,
  type Atom,
  type CustomFieldDef,
  type JqlIssue,
  type Query,
} from './jql';

export interface JiraResponse {
  status: number;
  /** The JSON body; undefined when Jira answers with no body (204, a 201 for a link). */
  json: unknown;
  /** A body that is not JSON (Jira's "XSRF check failed"). */
  text?: string;
  headers?: Record<string, string>;
}

export interface RecordedRequest {
  method: string;
  /** The path as requested, context path included, without the query. */
  path: string;
  query: Record<string, string>;
  body: unknown;
  headers?: Record<string, string>;
}

export interface StoredUser {
  name: string;
  key: string;
  displayName: string;
  emailAddress: string;
}

interface Named {
  id: string;
  name: string;
}

export interface StoredProject {
  id: string;
  key: string;
  name: string;
  lead: string | null;
  nextNumber: number;
  components: Named[];
  versions: Named[];
}

export interface StoredComment {
  id: string;
  author: string;
  updateAuthor: string;
  body: string;
  created: Date;
  updated: Date;
}

export interface StoredWorklog {
  id: string;
  author: string;
  comment: string;
  started: Date;
  seconds: number;
  created: Date;
}

export interface StoredIssue {
  id: string;
  key: string;
  /** Keys the issue had before it was moved; they still resolve to it. */
  formerKeys: string[];
  project: string;
  type: string;
  summary: string;
  description: string | null;
  status: string;
  resolution: string | null;
  resolutionDate: Date | null;
  priority: string | null;
  labels: string[];
  components: string[];
  fixVersions: string[];
  assignee: string | null;
  reporter: string | null;
  creator: string | null;
  parentId: string | null;
  /** Every sprint the issue has been in; at most one of them is open (active or future). */
  sprintIds: number[];
  custom: Record<string, unknown>;
  duedate: string | null;
  created: Date;
  updated: Date;
  comments: StoredComment[];
  worklogs: StoredWorklog[];
}

interface LinkType {
  id: string;
  name: string;
  inward: string;
  outward: string;
}

interface StoredLink {
  id: string;
  type: LinkType;
  /** The issue sent as `inwardIssue`: it "blocks" the destination. */
  sourceId: string;
  /** The issue sent as `outwardIssue`: it "is blocked by" the source. */
  destId: string;
}

interface StoredBoard {
  id: number;
  name: string;
  projectKey: string;
  /** The projects of the board's filter: `project in (…)`. */
  projectKeys: string[];
}

export type SprintState = 'active' | 'future' | 'closed';

interface StoredSprint {
  id: number;
  name: string;
  state: SprintState;
  boardId: number;
  startDate: Date | null;
  endDate: Date | null;
  completeDate: Date | null;
}

export interface IssueSpec {
  project: string;
  type?: string;
  summary: string;
  description?: string;
  status?: string;
  priority?: string;
  labels?: string[];
  components?: string[];
  fixVersions?: string[];
  assignee?: string;
  reporter?: string;
  parent?: string;
  sprint?: number;
  duedate?: string;
  custom?: Record<string, unknown>;
}

// ---------------------------------------------------------------- fixed configuration

const ISSUE_TYPES = [
  { id: '10001', name: 'Story', subtask: false, description: 'A user story.' },
  { id: '3', name: 'Task', subtask: false, description: 'A task that needs to be done.' },
  { id: '1', name: 'Bug', subtask: false, description: 'A problem which impairs or prevents the functions of the product.' },
  { id: '10000', name: 'Epic', subtask: false, description: 'A big user story that needs to be broken down.' },
  { id: '5', name: 'Sub-task', subtask: true, description: 'The sub-task of the issue' },
];

const STATUSES: Record<string, { id: string; category: { id: number; key: string; colorName: string; name: string } }> = {
  'To Do': { id: '10000', category: { id: 2, key: 'new', colorName: 'blue-gray', name: 'To Do' } },
  'In Progress': { id: '3', category: { id: 4, key: 'indeterminate', colorName: 'yellow', name: 'In Progress' } },
  Done: { id: '10001', category: { id: 3, key: 'done', colorName: 'green', name: 'Done' } },
};

const TRANSITIONS = [
  { id: '11', name: 'Start Progress', from: ['To Do'], to: 'In Progress' },
  { id: '21', name: 'Done', from: ['To Do', 'In Progress'], to: 'Done' },
  { id: '31', name: 'Reopen', from: ['Done'], to: 'To Do' },
];

// Jira's default priority scheme; `weight` sorts Highest above Lowest.
const PRIORITIES = [
  { id: '1', name: 'Highest', weight: 5 },
  { id: '2', name: 'High', weight: 4 },
  { id: '3', name: 'Medium', weight: 3 },
  { id: '4', name: 'Low', weight: 2 },
  { id: '5', name: 'Lowest', weight: 1 },
];

const RESOLUTIONS = [
  { id: '10000', name: 'Done', description: 'Work has been completed on this issue.' },
  { id: '10001', name: "Won't Do", description: 'This issue won\'t be actioned.' },
  { id: '10002', name: 'Duplicate', description: 'The problem is a duplicate of an existing issue.' },
  { id: '10003', name: 'Cannot Reproduce', description: 'All attempts at reproducing this issue failed.' },
];

const LINK_TYPES: LinkType[] = [
  { id: '10000', name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
  { id: '10002', name: 'Duplicate', inward: 'is duplicated by', outward: 'duplicates' },
  { id: '10003', name: 'Relates', inward: 'relates to', outward: 'relates to' },
];

const SPRINT_FIELD = 'customfield_10007';
const EPIC_LINK_FIELD = 'customfield_10008';
const RANK_FIELD = 'customfield_10005';

interface FieldDef {
  id: string;
  name: string;
  custom: boolean;
  navigable: boolean;
  orderable: boolean;
  clauseNames: string[];
  schema?: Record<string, unknown>;
}

const sys = (id: string, name: string, schema: Record<string, unknown> | undefined, clause: string[] = [id], navigable = true): FieldDef => ({
  id,
  name,
  custom: false,
  navigable,
  orderable: !['status', 'created', 'updated', 'creator', 'resolutiondate', 'issuelinks', 'subtasks', 'project'].includes(id),
  clauseNames: clause,
  ...(schema ? { schema } : {}),
});

const cust = (num: number, name: string, type: string, plugin: string, items?: string): FieldDef => ({
  id: `customfield_${num}`,
  name,
  custom: true,
  navigable: true,
  orderable: true,
  clauseNames: [`cf[${num}]`, name],
  schema: { type, ...(items ? { items } : {}), custom: plugin, customId: num },
});

const FIELDS: FieldDef[] = [
  sys('issuekey', 'Key', undefined, ['id', 'issue', 'issuekey', 'key']),
  sys('summary', 'Summary', { type: 'string', system: 'summary' }),
  sys('description', 'Description', { type: 'string', system: 'description' }),
  sys('issuetype', 'Issue Type', { type: 'issuetype', system: 'issuetype' }, ['issuetype', 'type']),
  sys('project', 'Project', { type: 'project', system: 'project' }),
  sys('status', 'Status', { type: 'status', system: 'status' }),
  sys('resolution', 'Resolution', { type: 'resolution', system: 'resolution' }),
  sys('resolutiondate', 'Resolved', { type: 'datetime', system: 'resolutiondate' }, ['resolutiondate', 'resolved']),
  sys('priority', 'Priority', { type: 'priority', system: 'priority' }),
  sys('labels', 'Labels', { type: 'array', items: 'string', system: 'labels' }),
  sys('components', 'Component/s', { type: 'array', items: 'component', system: 'components' }, ['component']),
  sys('fixVersions', 'Fix Version/s', { type: 'array', items: 'version', system: 'fixVersions' }, ['fixVersion']),
  sys('versions', 'Affects Version/s', { type: 'array', items: 'version', system: 'versions' }, ['affectedVersion']),
  sys('assignee', 'Assignee', { type: 'user', system: 'assignee' }),
  sys('reporter', 'Reporter', { type: 'user', system: 'reporter' }),
  sys('creator', 'Creator', { type: 'user', system: 'creator' }),
  sys('parent', 'Parent', undefined, ['parent']),
  sys('issuelinks', 'Linked Issues', { type: 'array', items: 'issuelinks', system: 'issuelinks' }, []),
  sys('subtasks', 'Sub-Tasks', { type: 'array', items: 'issuelinks', system: 'subtasks' }, ['subtasks']),
  sys('created', 'Created', { type: 'datetime', system: 'created' }, ['created', 'createdDate']),
  sys('updated', 'Updated', { type: 'datetime', system: 'updated' }, ['updated', 'updatedDate']),
  sys('duedate', 'Due Date', { type: 'date', system: 'duedate' }, ['due', 'duedate']),
  sys('comment', 'Comment', { type: 'comments-page', system: 'comment' }, ['comment'], false),
  sys('worklog', 'Log Work', { type: 'array', items: 'worklog', system: 'worklog' }, [], false),
  cust(10005, 'Rank', 'any', 'com.pyxis.greenhopper.jira:gh-lexo-rank'),
  cust(10007, 'Sprint', 'array', 'com.pyxis.greenhopper.jira:gh-sprint', 'string'),
  cust(10008, 'Epic Link', 'any', 'com.pyxis.greenhopper.jira:gh-epic-link'),
  cust(10100, 'Story Points', 'number', 'com.atlassian.jira.plugin.system.customfieldtypes:float'),
  cust(10200, 'Team', 'string', 'com.atlassian.jira.plugin.system.customfieldtypes:textfield'),
];

const NON_NAVIGABLE = new Set(FIELDS.filter((f) => !f.navigable).map((f) => f.id));

// Custom fields as JQL names them.
const JQL_CUSTOM: CustomFieldDef[] = [
  { id: SPRINT_FIELD, name: 'Sprint', kind: 'sprint' },
  { id: EPIC_LINK_FIELD, name: 'Epic Link', kind: 'key' },
  { id: 'customfield_10100', name: 'Story Points', kind: 'number' },
  { id: 'customfield_10200', name: 'Team', kind: 'text' },
];

const NOT_SIGNED_IN = 'You are not authenticated. Authentication required to perform this operation.';

/** Jira's time format: `2026-12-14T09:00:00.000+0000`. */
export function jiraTime(d: Date): string {
  return d.toISOString().replace('Z', '+0000');
}

// ---------------------------------------------------------------- errors

/** Thrown inside a handler; `handle` answers with it. */
class Fail extends Error {
  constructor(
    readonly status: number,
    readonly json: unknown,
  ) {
    super(`Jira ${status}`);
  }
}

const fail = (status: number, errorMessages: string[], errors: Record<string, string> = {}): Fail =>
  new Fail(status, { errorMessages, errors });
const ok = (json: unknown, status = 200): JiraResponse => ({ status, json });
const noContent = (): JiraResponse => ({ status: 204, json: undefined });

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown): string | undefined => (typeof x === 'string' ? x : undefined);

interface Ctx {
  q: Record<string, string>;
  body: unknown;
  me: StoredUser;
}

type Handler = (p: string[], c: Ctx) => JiraResponse;

// ---------------------------------------------------------------- the model

export class JiraModel {
  /** Username of the signed-in user; null answers every request 401. */
  signedInAs: string | null = null;
  /** The clock: every write stamps `updated` with it. */
  now: Date = new Date('2026-12-14T09:00:00Z');
  /** Every request handled, in order. */
  readonly requests: RecordedRequest[] = [];
  /** When true, a write with a foreign Origin and no `X-Atlassian-Token: no-check` gets 403 "XSRF check failed". */
  xsrfStrict = false;

  readonly origin: string;
  readonly contextPath: string;
  readonly baseUrl: string;

  private readonly users = new Map<string, StoredUser>();
  private readonly projects = new Map<string, StoredProject>();
  private readonly issues = new Map<string, StoredIssue>(); // by id
  private readonly links: StoredLink[] = [];
  private readonly boards = new Map<number, StoredBoard>();
  private readonly sprints = new Map<number, StoredSprint>();
  /** Issue ids, top first: Jira keeps one global rank that every board orders by. */
  private rankOrder: string[] = [];
  private seq = { user: 10000, project: 10000, issue: 10000, comment: 10000, worklog: 10000, link: 10000, component: 10000, version: 10000, board: 1, sprint: 1 };
  private readonly routes: [string, RegExp, Handler][];

  constructor(base: string) {
    const u = new URL(base);
    this.origin = u.origin;
    this.contextPath = u.pathname.replace(/\/+$/, '');
    this.baseUrl = this.origin + this.contextPath;
    this.routes = this.buildRoutes();
  }

  // -------------------------------------------------------------- builders

  user(name: string, displayName: string): StoredUser {
    const u: StoredUser = { name, key: `JIRAUSER${this.seq.user++}`, displayName, emailAddress: `${name}@example.com` };
    this.users.set(name.toLowerCase(), u);
    return u;
  }

  project(key: string, name: string): StoredProject {
    const p: StoredProject = { id: String(this.seq.project++), key, name, lead: null, nextNumber: 1, components: [], versions: [] };
    this.projects.set(key, p);
    return p;
  }

  component(project: string, name: string): string {
    const p = this.mustProject(project);
    const c = { id: String(this.seq.component++), name };
    p.components.push(c);
    return c.id;
  }

  version(project: string, name: string): string {
    const p = this.mustProject(project);
    const v = { id: String(this.seq.version++), name };
    p.versions.push(v);
    return v.id;
  }

  /** Adds an issue and returns its key. Components and versions it names are created when missing. */
  issue(spec: IssueSpec): string {
    const p = this.mustProject(spec.project);
    const type = ISSUE_TYPES.find((t) => t.name === (spec.type ?? 'Task'));
    if (!type) throw new Error(`unknown issue type ${spec.type}`);
    const status = spec.status ?? 'To Do';
    if (!STATUSES[status]) throw new Error(`unknown status ${status}`);
    for (const c of spec.components ?? []) if (!p.components.some((x) => x.name === c)) this.component(p.key, c);
    for (const v of spec.fixVersions ?? []) if (!p.versions.some((x) => x.name === v)) this.version(p.key, v);
    const parent = spec.parent ? this.find(spec.parent) : undefined;
    if (spec.parent && !parent) throw new Error(`unknown parent ${spec.parent}`);
    if (spec.sprint !== undefined && !this.sprints.has(spec.sprint)) throw new Error(`unknown sprint ${spec.sprint}`);
    const now = new Date(this.now);
    const issue: StoredIssue = {
      id: String(this.seq.issue++),
      key: `${p.key}-${p.nextNumber++}`,
      formerKeys: [],
      project: p.key,
      type: type.name,
      summary: spec.summary,
      description: spec.description ?? null,
      status,
      resolution: status === 'Done' ? 'Done' : null,
      resolutionDate: status === 'Done' ? now : null,
      priority: spec.priority ?? 'Medium',
      labels: [...(spec.labels ?? [])],
      components: [...(spec.components ?? [])],
      fixVersions: [...(spec.fixVersions ?? [])],
      assignee: spec.assignee ?? null,
      reporter: spec.reporter ?? this.signedInAs,
      creator: spec.reporter ?? this.signedInAs,
      parentId: parent?.id ?? null,
      sprintIds: spec.sprint !== undefined ? [spec.sprint] : [],
      custom: { ...(spec.custom ?? {}) },
      duedate: spec.duedate ?? null,
      created: now,
      updated: now,
      comments: [],
      worklogs: [],
    };
    this.issues.set(issue.id, issue);
    this.rankOrder.push(issue.id);
    return issue.key;
  }

  comment(key: string, author: string, body: string): string {
    const issue = this.mustIssue(key);
    const c = this.addComment(issue, author, body);
    return c.id;
  }

  /** Links two issues: `from` <outward> `to`, e.g. link('ATK-1', 'Blocks', 'ATK-2') = ATK-1 blocks ATK-2. */
  link(from: string, typeName: string, to: string): string {
    const type = LINK_TYPES.find((t) => t.name === typeName);
    if (!type) throw new Error(`unknown link type ${typeName}`);
    const l = { id: String(this.seq.link++), type, sourceId: this.mustIssue(from).id, destId: this.mustIssue(to).id };
    this.links.push(l);
    return l.id;
  }

  /** A scrum board whose filter is `project in (projectKey, …extraProjectKeys) ORDER BY Rank ASC`. */
  board(name: string, projectKey: string, extraProjectKeys: string[] = []): number {
    this.mustProject(projectKey);
    for (const k of extraProjectKeys) this.mustProject(k);
    const b = { id: this.seq.board++, name, projectKey, projectKeys: [projectKey, ...extraProjectKeys] };
    this.boards.set(b.id, b);
    return b.id;
  }

  sprint(boardId: number, name: string, state: SprintState): number {
    if (!this.boards.has(boardId)) throw new Error(`unknown board ${boardId}`);
    const day = 864e5;
    const t = this.now.getTime();
    const s: StoredSprint = {
      id: this.seq.sprint++,
      name,
      state,
      boardId,
      startDate: state === 'future' ? null : new Date(t - (state === 'closed' ? 21 : 7) * day),
      endDate: state === 'future' ? null : new Date(t + (state === 'closed' ? -7 : 7) * day),
      completeDate: state === 'closed' ? new Date(t - 7 * day) : null,
    };
    this.sprints.set(s.id, s);
    return s.id;
  }

  /**
   * Moves an issue (and its sub-tasks) to another project, as Jira's Move does: it gets
   * a new key there, and its old key keeps resolving to it. Components and versions,
   * which belong to the old project, are dropped. Returns the new key.
   */
  move(key: string, toProject: string): string {
    const issue = this.mustIssue(key);
    const p = this.mustProject(toProject);
    const moveOne = (i: StoredIssue): void => {
      i.formerKeys.push(i.key);
      i.key = `${p.key}-${p.nextNumber++}`;
      i.project = p.key;
      i.components = [];
      i.fixVersions = [];
      this.touch(i);
    };
    moveOne(issue);
    for (const child of this.children(issue)) if (this.typeOf(child).subtask) moveOne(child);
    return issue.key;
  }

  // -------------------------------------------------------------- read helpers for tests

  /** The stored issue by key (old keys of a moved issue included) or id. */
  get(key: string): StoredIssue | undefined {
    return this.find(key);
  }

  comments(key: string): StoredComment[] {
    return this.mustIssue(key).comments;
  }

  /** Issue keys in rank order, top first. */
  ranked(): string[] {
    return this.rankOrder.map((id) => this.issues.get(id)?.key ?? id);
  }

  // -------------------------------------------------------------- HTTP

  handle(method: string, url: string, body: unknown, headers: Record<string, string> = {}): JiraResponse {
    const u = new URL(url, this.baseUrl + '/');
    const m = method.toUpperCase();
    const hdrs = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    const query = Object.fromEntries(u.searchParams);
    this.requests.push({ method: m, path: u.pathname, query, body, headers: hdrs });

    const notFound = ok({ errorMessages: [`null for uri: ${this.origin}${u.pathname}${u.search}`] }, 404);
    if (this.contextPath && !u.pathname.startsWith(this.contextPath + '/')) return notFound;
    const path = u.pathname.slice(this.contextPath.length);

    const me = this.signedInAs === null ? undefined : this.users.get(this.signedInAs.toLowerCase());
    if (!me) return ok({ errorMessages: [NOT_SIGNED_IN], errors: {} }, 401);

    if (this.xsrfStrict && !['GET', 'HEAD', 'OPTIONS'].includes(m)) {
      const origin = hdrs['origin'];
      if (origin && origin !== this.origin && hdrs['x-atlassian-token'] !== 'no-check') {
        return { status: 403, json: undefined, text: 'XSRF check failed' };
      }
    }

    let pathMatched = false;
    for (const [rm, re, handler] of this.routes) {
      const match = re.exec(path);
      if (!match) continue;
      pathMatched = true;
      if (rm !== m) continue;
      const params = match.slice(1).map((s) => decodeURIComponent(s ?? ''));
      try {
        return handler(params, { q: query, body, me });
      } catch (e) {
        if (e instanceof Fail) return ok(e.json, e.status);
        if (e instanceof JqlError) return ok({ errorMessages: [e.message], errors: {} }, 400);
        throw e;
      }
    }
    // Jira answers a known resource with a method it lacks 405, with no body.
    return pathMatched ? { status: 405, json: undefined } : notFound;
  }

  private buildRoutes(): [string, RegExp, Handler][] {
    const api = '/rest/api/2';
    const agile = '/rest/agile/1.0';
    const r = (method: string, path: string, h: Handler): [string, RegExp, Handler] => [
      method,
      new RegExp('^' + path.replace(/\{\w+\}/g, '([^/]+)') + '/?$'),
      h,
    ];
    return [
      r('GET', `${api}/myself`, (_, c) => ok(this.myselfJson(c.me))),
      r('GET', `${api}/serverInfo`, () => ok(this.serverInfo())),
      r('GET', `${api}/project`, () => ok([...this.projects.values()].map((p) => this.projectJson(p)))),
      r('GET', `${api}/project/{key}`, ([k]) => ok(this.projectFullJson(this.projectOr404(k)))),
      r('GET', `${api}/project/{key}/components`, ([k]) => {
        const p = this.projectOr404(k);
        return ok(p.components.map((x) => this.componentJson(p, x)));
      }),
      r('GET', `${api}/project/{key}/versions`, ([k]) => {
        const p = this.projectOr404(k);
        return ok(p.versions.map((x) => this.versionJson(p, x)));
      }),
      r('GET', `${api}/field`, () => ok(FIELDS.map(fieldJson))),
      r('GET', `${api}/search`, (_, c) => ok(this.search(c.q['jql'] ?? '', c.q, c.q['fields'], c.me))),
      r('POST', `${api}/search`, (_, c) => {
        const b = isObj(c.body) ? c.body : {};
        const q: Record<string, string> = {};
        for (const k of ['startAt', 'maxResults', 'validateQuery']) if (b[k] !== undefined) q[k] = String(b[k]);
        if (Array.isArray(b['expand'])) q['expand'] = b['expand'].join(',');
        const fields = Array.isArray(b['fields']) ? b['fields'].map(String) : undefined;
        return ok(this.search(str(b['jql']) ?? '', q, fields, c.me));
      }),
      r('POST', `${api}/issue`, (_, c) => this.createIssue(c)),
      r('GET', `${api}/issue/createmeta/{project}/issuetypes`, ([k]) => this.createMetaTypes(k)),
      r('GET', `${api}/issue/createmeta/{project}/issuetypes/{type}`, ([k, t]) => this.createMetaFields(k, t)),
      r('GET', `${api}/issue/{key}`, ([k], c) => ok(this.issueJson(this.issueOr404(k), this.selector(c.q['fields'], '*all'), false, c.q['expand']))),
      r('PUT', `${api}/issue/{key}`, ([k], c) => this.editIssue(this.issueOr404(k), c)),
      r('DELETE', `${api}/issue/{key}`, ([k], c) => this.deleteIssue(this.issueOr404(k), c.q['deleteSubtasks'] === 'true')),
      r('GET', `${api}/issue/{key}/comment`, ([k], c) => this.listComments(this.issueOr404(k), c.q)),
      r('POST', `${api}/issue/{key}/comment`, ([k], c) => {
        const issue = this.issueOr404(k);
        const text = isObj(c.body) ? str(c.body['body']) : undefined;
        if (!text || !text.trim()) throw fail(400, [], { comment: 'Comment body can not be empty!' });
        return ok(this.commentJson(issue, this.addComment(issue, c.me.name, text)), 201);
      }),
      r('GET', `${api}/issue/{key}/comment/{id}`, ([k, id]) => {
        const issue = this.issueOr404(k);
        return ok(this.commentJson(issue, this.commentOr404(issue, id)));
      }),
      r('PUT', `${api}/issue/{key}/comment/{id}`, ([k, id], c) => {
        const issue = this.issueOr404(k);
        const cm = this.commentOr404(issue, id);
        const text = isObj(c.body) ? str(c.body['body']) : undefined;
        if (!text || !text.trim()) throw fail(400, [], { comment: 'Comment body can not be empty!' });
        cm.body = text;
        cm.updateAuthor = c.me.name;
        cm.updated = new Date(this.now);
        this.touch(issue);
        return ok(this.commentJson(issue, cm));
      }),
      r('DELETE', `${api}/issue/{key}/comment/{id}`, ([k, id]) => {
        const issue = this.issueOr404(k);
        const cm = this.commentOr404(issue, id);
        issue.comments = issue.comments.filter((x) => x !== cm);
        this.touch(issue);
        return noContent();
      }),
      r('GET', `${api}/issue/{key}/transitions`, ([k], c) => {
        const issue = this.issueOr404(k);
        const list = TRANSITIONS.filter((t) => t.from.includes(issue.status) && (!c.q['transitionId'] || c.q['transitionId'] === t.id));
        return ok({ expand: 'transitions', transitions: list.map((t) => this.transitionJson(t)) });
      }),
      r('POST', `${api}/issue/{key}/transitions`, ([k], c) => this.doTransition(this.issueOr404(k), c)),
      r('PUT', `${api}/issue/{key}/assignee`, ([k], c) => {
        const issue = this.issueOr404(k);
        const name = isObj(c.body) ? c.body['name'] : null;
        if (name === null || name === undefined || name === '-1') issue.assignee = null;
        else {
          const u = typeof name === 'string' ? this.users.get(name.toLowerCase()) : undefined;
          if (!u) throw fail(400, [], { assignee: `User '${String(name)}' does not exist.` });
          issue.assignee = u.name;
        }
        this.touch(issue);
        return noContent();
      }),
      r('GET', `${api}/issue/{key}/worklog`, ([k], c) => {
        const issue = this.issueOr404(k);
        const { startAt, maxResults } = paging(c.q, issue.worklogs.length);
        const page = issue.worklogs.slice(startAt, startAt + maxResults);
        return ok({ startAt, maxResults, total: issue.worklogs.length, worklogs: page.map((w) => this.worklogJson(issue, w)) });
      }),
      r('POST', `${api}/issue/{key}/worklog`, ([k], c) => this.addWorklog(this.issueOr404(k), c)),
      r('GET', `${api}/user/assignable/search`, (_, c) => this.assignable(c.q)),
      r('POST', `${api}/issueLink`, (_, c) => this.createLink(c)),
      r('GET', `${api}/issueLink/{id}`, ([id]) => {
        const l = this.linkOr404(id);
        return ok({
          id: l.id,
          self: `${this.baseUrl}${api}/issueLink/${l.id}`,
          type: this.linkTypeJson(l.type),
          inwardIssue: this.issueRef(this.byId(l.sourceId)),
          outwardIssue: this.issueRef(this.byId(l.destId)),
        });
      }),
      r('DELETE', `${api}/issueLink/{id}`, ([id]) => {
        const l = this.linkOr404(id);
        this.links.splice(this.links.indexOf(l), 1);
        this.touch(this.byId(l.sourceId));
        this.touch(this.byId(l.destId));
        return noContent();
      }),
      r('GET', `${api}/issueLinkType`, () => ok({ issueLinkTypes: LINK_TYPES.map((t) => this.linkTypeJson(t)) })),

      r('GET', `${agile}/board`, (_, c) => this.listBoards(c.q)),
      r('GET', `${agile}/board/{id}`, ([id]) => ok(this.boardJson(this.boardOr404(id)))),
      r('GET', `${agile}/board/{id}/sprint`, ([id], c) => {
        const b = this.boardOr404(id);
        const states = c.q['state'] ? c.q['state'].split(',').map((s) => s.trim()) : null;
        const all = [...this.sprints.values()].filter((s) => s.boardId === b.id && (!states || states.includes(s.state)));
        const { startAt, maxResults } = paging(c.q, 50);
        const values = all.slice(startAt, startAt + maxResults);
        return ok({ maxResults, startAt, isLast: startAt + values.length >= all.length, values: values.map((s) => this.sprintJson(s)) });
      }),
      r('GET', `${agile}/board/{id}/issue`, ([id], c) => {
        const b = this.boardOr404(id);
        return ok(this.agileIssues((i) => this.onBoard(b, i), c));
      }),
      r('GET', `${agile}/board/{id}/backlog`, ([id], c) => {
        const b = this.boardOr404(id);
        return ok(this.agileIssues((i) => this.onBoard(b, i) && !this.openSprint(i) && i.status !== 'Done', c));
      }),
      r('GET', `${agile}/board/{id}/sprint/{sprint}/issue`, ([id, sid], c) => {
        const b = this.boardOr404(id);
        const s = this.sprintOr404(sid);
        return ok(this.agileIssues((i) => this.onBoard(b, i) && i.sprintIds.includes(s.id), c));
      }),
      r('GET', `${agile}/sprint/{id}`, ([id]) => ok(this.sprintJson(this.sprintOr404(id)))),
      r('GET', `${agile}/sprint/{id}/issue`, ([id], c) => {
        const s = this.sprintOr404(id);
        return ok(this.agileIssues((i) => i.sprintIds.includes(s.id), c));
      }),
      r('POST', `${agile}/sprint/{id}/issue`, ([id], c) => {
        const s = this.sprintOr404(id);
        if (s.state === 'closed') throw fail(400, ['Issues cannot be moved to a closed sprint.']);
        for (const issue of this.issueList(c.body)) this.putInSprint(issue, s.id);
        this.rankIfAsked(c.body);
        return noContent();
      }),
      r('POST', `${agile}/backlog/issue`, (_, c) => {
        for (const issue of this.issueList(c.body)) this.putInSprint(issue, null);
        return noContent();
      }),
      r('PUT', `${agile}/issue/rank`, (_, c) => {
        if (!this.rankIfAsked(c.body)) throw fail(400, ['rankBeforeIssue or rankAfterIssue is required.']);
        return noContent();
      }),
      r('GET', `${agile}/issue/{key}`, ([k], c) => ok(this.issueJson(this.issueOr404(k), this.selector(c.q['fields'], '*all'), true, c.q['expand']))),
    ];
  }

  // -------------------------------------------------------------- lookups

  private find(keyOrId: string): StoredIssue | undefined {
    const k = keyOrId.toUpperCase();
    for (const i of this.issues.values()) {
      if (i.id === keyOrId || i.key === k || i.formerKeys.includes(k)) return i;
    }
    return undefined;
  }

  private mustIssue(key: string): StoredIssue {
    const i = this.find(key);
    if (!i) throw new Error(`unknown issue ${key}`);
    return i;
  }

  private issueOr404(key: string | undefined): StoredIssue {
    const i = key ? this.find(key) : undefined;
    if (!i) throw fail(404, ['Issue Does Not Exist']);
    return i;
  }

  private byId(id: string): StoredIssue {
    const i = this.issues.get(id);
    if (!i) throw new Error(`dangling issue id ${id}`);
    return i;
  }

  private mustProject(key: string): StoredProject {
    const p = this.projects.get(key);
    if (!p) throw new Error(`unknown project ${key}`);
    return p;
  }

  private findProject(keyOrId: string): StoredProject | undefined {
    for (const p of this.projects.values()) if (p.key === keyOrId.toUpperCase() || p.id === keyOrId) return p;
    return undefined;
  }

  private projectOr404(key: string | undefined): StoredProject {
    const p = key ? this.findProject(key) : undefined;
    if (!p) throw fail(404, [`No project could be found with key '${key}'.`]);
    return p;
  }

  private boardOr404(id: string | undefined): StoredBoard {
    const b = this.boards.get(Number(id));
    if (!b) throw fail(404, ['Board does not exist or you do not have permission to see it.']);
    return b;
  }

  private sprintOr404(id: string | undefined): StoredSprint {
    const s = this.sprints.get(Number(id));
    if (!s) throw fail(404, [`Sprint with id ${id} does not exist or you do not have permission to see it.`]);
    return s;
  }

  private commentOr404(issue: StoredIssue, id: string | undefined): StoredComment {
    const c = issue.comments.find((x) => x.id === id);
    if (!c) throw fail(404, [`Can not find a comment for the id: ${id}.`]);
    return c;
  }

  private linkOr404(id: string | undefined): StoredLink {
    const l = this.links.find((x) => x.id === id);
    if (!l) throw fail(404, [`No issue link with id '${id}' exists.`]);
    return l;
  }

  private typeOf(issue: StoredIssue): (typeof ISSUE_TYPES)[number] {
    return ISSUE_TYPES.find((t) => t.name === issue.type) ?? (ISSUE_TYPES[1] as (typeof ISSUE_TYPES)[number]);
  }

  private parentOf(issue: StoredIssue): StoredIssue | undefined {
    return issue.parentId ? this.issues.get(issue.parentId) : undefined;
  }

  private children(issue: StoredIssue): StoredIssue[] {
    return [...this.issues.values()].filter((i) => i.parentId === issue.id);
  }

  /** The epic an issue belongs to through Epic Link (a non-sub-task whose parent is an Epic). */
  private epicOf(issue: StoredIssue): StoredIssue | undefined {
    const p = this.parentOf(issue);
    return p && p.type === 'Epic' && !this.typeOf(issue).subtask ? p : undefined;
  }

  private openSprint(issue: StoredIssue): StoredSprint | undefined {
    return issue.sprintIds.map((id) => this.sprints.get(id)).find((s) => s && s.state !== 'closed');
  }

  private onBoard(b: StoredBoard, issue: StoredIssue): boolean {
    return b.projectKeys.includes(issue.project);
  }

  private touch(issue: StoredIssue): void {
    issue.updated = new Date(this.now);
  }

  private addComment(issue: StoredIssue, author: string, body: string): StoredComment {
    const now = new Date(this.now);
    const c = { id: String(this.seq.comment++), author, updateAuthor: author, body, created: now, updated: now };
    issue.comments.push(c);
    this.touch(issue);
    return c;
  }

  // -------------------------------------------------------------- JSON shapes

  private userJson(name: string | null): unknown {
    if (name === null) return null;
    const u = this.users.get(name.toLowerCase());
    if (!u) return { name, key: name, displayName: name, active: false };
    return {
      self: `${this.baseUrl}/rest/api/2/user?username=${encodeURIComponent(u.name)}`,
      name: u.name,
      key: u.key,
      emailAddress: u.emailAddress,
      avatarUrls: this.avatars(`ownerId=${u.key}`),
      displayName: u.displayName,
      active: true,
      timeZone: 'Europe/Zurich',
    };
  }

  private myselfJson(me: StoredUser): unknown {
    return {
      ...(this.userJson(me.name) as Obj),
      locale: 'en_US',
      deleted: false,
      groups: { size: 1, items: [] },
      applicationRoles: { size: 1, items: [] },
      expand: 'groups,applicationRoles',
    };
  }

  private serverInfo(): unknown {
    return {
      baseUrl: this.baseUrl,
      version: '9.12.0',
      versionNumbers: [9, 12, 0],
      deploymentType: 'Server',
      buildNumber: 9120000,
      buildDate: '2023-11-28T00:00:00.000+0000',
      serverTime: jiraTime(this.now),
      scmInfo: 'test',
      serverTitle: 'Jira',
    };
  }

  private avatars(q: string): Record<string, string> {
    const a = `${this.baseUrl}/secure/useravatar?${q}`;
    return { '48x48': a, '24x24': `${a}&size=small`, '16x16': `${a}&size=xsmall`, '32x32': `${a}&size=medium` };
  }

  private projectJson(p: StoredProject): Obj {
    return {
      expand: 'description,lead,url,projectKeys',
      self: `${this.baseUrl}/rest/api/2/project/${p.id}`,
      id: p.id,
      key: p.key,
      name: p.name,
      avatarUrls: this.avatars(`pid=${p.id}`),
      projectTypeKey: 'software',
    };
  }

  private projectFullJson(p: StoredProject): unknown {
    return {
      ...this.projectJson(p),
      description: '',
      lead: this.userJson(p.lead),
      components: p.components.map((c) => this.componentJson(p, c)),
      issueTypes: ISSUE_TYPES.map((t) => this.typeJson(t)),
      versions: p.versions.map((v) => this.versionJson(p, v)),
      archived: false,
    };
  }

  private componentJson(p: StoredProject, c: Named): unknown {
    return { self: `${this.baseUrl}/rest/api/2/component/${c.id}`, id: c.id, name: c.name, project: p.key, projectId: Number(p.id), isAssigneeTypeValid: false };
  }

  private versionJson(p: StoredProject, v: Named): unknown {
    return { self: `${this.baseUrl}/rest/api/2/version/${v.id}`, id: v.id, name: v.name, archived: false, released: false, projectId: Number(p.id) };
  }

  private typeJson(t: (typeof ISSUE_TYPES)[number]): unknown {
    return {
      self: `${this.baseUrl}/rest/api/2/issuetype/${t.id}`,
      id: t.id,
      description: t.description,
      iconUrl: `${this.baseUrl}/secure/viewavatar?size=xsmall&avatarId=${t.id}&avatarType=issuetype`,
      name: t.name,
      subtask: t.subtask,
    };
  }

  private statusJson(name: string): unknown {
    const s = STATUSES[name] ?? STATUSES['To Do'];
    if (!s) return null;
    return {
      self: `${this.baseUrl}/rest/api/2/status/${s.id}`,
      description: '',
      iconUrl: `${this.baseUrl}/images/icons/statuses/generic.png`,
      name,
      id: s.id,
      statusCategory: { self: `${this.baseUrl}/rest/api/2/statuscategory/${s.category.id}`, ...s.category },
    };
  }

  private priorityJson(name: string | null): unknown {
    const p = PRIORITIES.find((x) => x.name === name);
    if (!p) return null;
    return { self: `${this.baseUrl}/rest/api/2/priority/${p.id}`, iconUrl: `${this.baseUrl}/images/icons/priorities/${p.name.toLowerCase()}.svg`, name: p.name, id: p.id };
  }

  private resolutionJson(name: string | null): unknown {
    const r = RESOLUTIONS.find((x) => x.name === name);
    if (!r) return null;
    return { self: `${this.baseUrl}/rest/api/2/resolution/${r.id}`, id: r.id, description: r.description, name: r.name };
  }

  private linkTypeJson(t: LinkType): unknown {
    return { id: t.id, name: t.name, inward: t.inward, outward: t.outward, self: `${this.baseUrl}/rest/api/2/issueLinkType/${t.id}` };
  }

  private transitionJson(t: (typeof TRANSITIONS)[number]): unknown {
    return { id: t.id, name: t.name, to: this.statusJson(t.to), hasScreen: t.id === '21', isGlobal: false, isInitial: false, isConditional: false };
  }

  /** The short form of an issue Jira nests in links, sub-tasks and parent. */
  private issueRef(i: StoredIssue): unknown {
    return {
      id: i.id,
      key: i.key,
      self: `${this.baseUrl}/rest/api/2/issue/${i.id}`,
      fields: { summary: i.summary, status: this.statusJson(i.status), priority: this.priorityJson(i.priority), issuetype: this.typeJson(this.typeOf(i)) },
    };
  }

  private commentJson(issue: StoredIssue, c: StoredComment): unknown {
    return {
      self: `${this.baseUrl}/rest/api/2/issue/${issue.id}/comment/${c.id}`,
      id: c.id,
      author: this.userJson(c.author),
      body: c.body,
      updateAuthor: this.userJson(c.updateAuthor),
      created: jiraTime(c.created),
      updated: jiraTime(c.updated),
    };
  }

  private worklogJson(issue: StoredIssue, w: StoredWorklog): unknown {
    return {
      self: `${this.baseUrl}/rest/api/2/issue/${issue.id}/worklog/${w.id}`,
      author: this.userJson(w.author),
      updateAuthor: this.userJson(w.author),
      comment: w.comment,
      created: jiraTime(w.created),
      updated: jiraTime(w.created),
      started: jiraTime(w.started),
      timeSpent: formatDuration(w.seconds),
      timeSpentSeconds: w.seconds,
      id: w.id,
      issueId: issue.id,
    };
  }

  private sprintJson(s: StoredSprint): Obj {
    return {
      id: s.id,
      self: `${this.baseUrl}/rest/agile/1.0/sprint/${s.id}`,
      state: s.state,
      name: s.name,
      ...(s.startDate ? { startDate: jiraTime(s.startDate), activatedDate: jiraTime(s.startDate) } : {}),
      ...(s.endDate ? { endDate: jiraTime(s.endDate) } : {}),
      ...(s.completeDate ? { completeDate: jiraTime(s.completeDate) } : {}),
      originBoardId: s.boardId,
      goal: '',
      synced: false,
      autoStartStop: false,
    };
  }

  /** The Sprint custom field as REST v2 gives it in Jira 9: GreenHopper's toString of each sprint. */
  private sprintFieldValue(issue: StoredIssue): string[] | null {
    if (issue.sprintIds.length === 0) return null;
    return issue.sprintIds.flatMap((id) => {
      const s = this.sprints.get(id);
      if (!s) return [];
      const d = (x: Date | null): string => (x ? x.toISOString() : '<null>');
      return [
        `com.atlassian.greenhopper.service.sprint.Sprint@${(0x1a2b3c + s.id).toString(16)}[id=${s.id},rapidViewId=${s.boardId},state=${s.state.toUpperCase()},name=${s.name},startDate=${d(s.startDate)},endDate=${d(s.endDate)},completeDate=${d(s.completeDate)},activatedDate=${d(s.startDate)},sequence=${s.id},goal=,autoStartStop=false,synced=false]`,
      ];
    });
  }

  private boardJson(b: StoredBoard): unknown {
    const p = this.mustProject(b.projectKey);
    return {
      id: b.id,
      self: `${this.baseUrl}/rest/agile/1.0/board/${b.id}`,
      name: b.name,
      type: 'scrum',
      location: {
        projectId: Number(p.id),
        displayName: `${p.name} (${p.key})`,
        projectName: p.name,
        projectKey: p.key,
        projectTypeKey: 'software',
        avatarURI: `/secure/projectavatar?size=xsmall&pid=${p.id}`,
        name: `${p.name} (${p.key})`,
      },
    };
  }

  /** Which fields to answer, from Jira's `fields` parameter: ids, `*all`, `*navigable`, `-id`. */
  private selector(spec: string | string[] | undefined, dflt: '*all' | '*navigable'): (id: string) => boolean {
    const parts = (Array.isArray(spec) ? spec : (spec ?? '').split(',')).map((s) => s.trim()).filter(Boolean);
    const inc = new Set(parts.filter((p) => !p.startsWith('-')));
    const exc = new Set(parts.filter((p) => p.startsWith('-')).map((p) => p.slice(1)));
    if (inc.size === 0) inc.add(dflt);
    const all = inc.has('*all');
    const nav = inc.has('*navigable');
    return (id) => !exc.has(id) && (all || inc.has(id) || (nav && !NON_NAVIGABLE.has(id)));
  }

  private issueJson(issue: StoredIssue, want: (id: string) => boolean, agile: boolean, expand?: string): unknown {
    const p = this.mustProject(issue.project);
    const parent = this.parentOf(issue);
    const epic = this.epicOf(issue);
    const value: Record<string, () => unknown> = {
      summary: () => issue.summary,
      description: () => issue.description,
      issuetype: () => this.typeJson(this.typeOf(issue)),
      project: () => this.projectJson(p),
      status: () => this.statusJson(issue.status),
      resolution: () => this.resolutionJson(issue.resolution),
      resolutiondate: () => (issue.resolutionDate ? jiraTime(issue.resolutionDate) : null),
      priority: () => this.priorityJson(issue.priority),
      labels: () => [...issue.labels],
      components: () => issue.components.map((n) => this.componentJson(p, p.components.find((c) => c.name === n) ?? { id: '0', name: n })),
      fixVersions: () => issue.fixVersions.map((n) => this.versionJson(p, p.versions.find((v) => v.name === n) ?? { id: '0', name: n })),
      versions: () => [],
      assignee: () => this.userJson(issue.assignee),
      reporter: () => this.userJson(issue.reporter),
      creator: () => this.userJson(issue.creator),
      issuelinks: () => this.linksOf(issue),
      subtasks: () => this.children(issue).filter((c) => !this.epicOf(c)).map((c) => this.issueRef(c)),
      created: () => jiraTime(issue.created),
      updated: () => jiraTime(issue.updated),
      duedate: () => issue.duedate,
      comment: () => ({
        comments: issue.comments.map((c) => this.commentJson(issue, c)),
        maxResults: issue.comments.length,
        total: issue.comments.length,
        startAt: 0,
      }),
      worklog: () => ({
        startAt: 0,
        maxResults: 20,
        total: issue.worklogs.length,
        worklogs: issue.worklogs.slice(0, 20).map((w) => this.worklogJson(issue, w)),
      }),
      [RANK_FIELD]: () => `0|i${this.rankOrder.indexOf(issue.id).toString(36).padStart(5, '0')}:`,
      [SPRINT_FIELD]: () => this.sprintFieldValue(issue),
      [EPIC_LINK_FIELD]: () => epic?.key ?? null,
      customfield_10100: () => issue.custom['customfield_10100'] ?? null,
      customfield_10200: () => issue.custom['customfield_10200'] ?? null,
    };
    if (parent) value['parent'] = () => this.issueRef(parent);
    for (const [id, v] of Object.entries(issue.custom)) if (!(id in value)) value[id] = () => v;
    if (agile) {
      // The agile API adds these to an issue.
      const open = this.openSprint(issue);
      value['sprint'] = () => (open ? this.sprintJson(open) : null);
      value['closedSprints'] = () =>
        issue.sprintIds.map((id) => this.sprints.get(id)).filter((s): s is StoredSprint => s?.state === 'closed').map((s) => this.sprintJson(s));
      value['flagged'] = () => false;
      value['epic'] = () =>
        epic ? { id: Number(epic.id), key: epic.key, self: `${this.baseUrl}/rest/agile/1.0/epic/${epic.id}`, name: epic.summary, summary: epic.summary, color: { key: 'color_1' }, done: epic.status === 'Done' } : null;
    }
    const fields: Obj = {};
    for (const [id, get] of Object.entries(value)) if (want(id)) fields[id] = get();
    const json: Obj = {
      expand: 'renderedFields,names,schema,operations,editmeta,changelog,versionedRepresentations',
      id: issue.id,
      self: `${this.baseUrl}/rest/api/2/issue/${issue.id}`,
      key: issue.key,
      fields,
    };
    if (expand?.split(',').includes('names')) json['names'] = this.names(Object.keys(fields));
    return json;
  }

  private names(ids: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const id of ids) out[id] = FIELDS.find((f) => f.id === id)?.name ?? id;
    return out;
  }

  private linksOf(issue: StoredIssue): unknown[] {
    const out: unknown[] = [];
    for (const l of this.links) {
      const self = `${this.baseUrl}/rest/api/2/issueLink/${l.id}`;
      if (l.sourceId === issue.id) out.push({ id: l.id, self, type: this.linkTypeJson(l.type), outwardIssue: this.issueRef(this.byId(l.destId)) });
      if (l.destId === issue.id) out.push({ id: l.id, self, type: this.linkTypeJson(l.type), inwardIssue: this.issueRef(this.byId(l.sourceId)) });
    }
    return out;
  }

  // -------------------------------------------------------------- JQL

  /** The issue as the JQL evaluator sees it. */
  private view(issue: StoredIssue): JqlIssue {
    const p = this.mustProject(issue.project);
    const type = this.typeOf(issue);
    const user = (name: string | null): Atom[] => {
      if (!name) return [];
      const u = this.users.get(name.toLowerCase());
      return [{ aliases: u ? [u.name, u.key, u.emailAddress, u.displayName] : [name] }];
    };
    const keyAtom = (i: StoredIssue): Atom[] => [{ aliases: [i.key, ...i.formerKeys, i.id] }];
    const parent = this.parentOf(issue);
    const epic = this.epicOf(issue);
    const [proj, num] = issue.key.split('-');
    const prio = PRIORITIES.find((x) => x.name === issue.priority);
    const v: JqlIssue = {
      project: [{ aliases: [p.key, p.name, p.id] }],
      issuekey: [{ aliases: [issue.key, ...issue.formerKeys, issue.id], sort: `${proj}-${(num ?? '').padStart(9, '0')}` }],
      issuetype: [{ aliases: [type.name, type.id] }],
      status: [{ aliases: [issue.status, STATUSES[issue.status]?.id ?? ''] }],
      resolution: issue.resolution ? [{ aliases: [issue.resolution] }] : [],
      priority: prio ? [{ aliases: [prio.name, prio.id], num: prio.weight }] : [],
      assignee: user(issue.assignee),
      reporter: user(issue.reporter),
      labels: issue.labels.map((l) => ({ aliases: [l] })),
      component: issue.components.map((c) => ({ aliases: [c, p.components.find((x) => x.name === c)?.id ?? ''] })),
      fixVersion: issue.fixVersions.map((c) => ({ aliases: [c, p.versions.find((x) => x.name === c)?.id ?? ''] })),
      summary: [{ aliases: [issue.summary] }],
      description: issue.description ? [{ aliases: [issue.description] }] : [],
      comment: issue.comments.map((c) => ({ aliases: [c.body] })),
      sprint: issue.sprintIds.flatMap((id) => {
        const s = this.sprints.get(id);
        return s ? [{ aliases: [String(s.id), s.name], state: s.state }] : [];
      }),
      parent: parent ? keyAtom(parent) : [],
      [EPIC_LINK_FIELD]: epic ? keyAtom(epic) : [],
      created: [{ num: issue.created.getTime() }],
      updated: [{ num: issue.updated.getTime() }],
      due: issue.duedate ? [{ num: Date.parse(issue.duedate + 'T00:00:00Z') }] : [],
      rank: [{ num: this.rankOrder.indexOf(issue.id) }],
    };
    for (const [id, val] of Object.entries(issue.custom)) {
      if (typeof val === 'number') v[id] = [{ num: val }];
      else if (typeof val === 'string') v[id] = [{ aliases: [val] }];
    }
    return v;
  }

  /** Parses a query and checks its values exist, as Jira does with validateQuery=strict. */
  private parse(jql: string, validate: boolean): Query {
    const q = parseQuery(jql, JQL_CUSTOM);
    if (!validate) return q;
    const errors: string[] = [];
    for (const c of clausesOf(q.where)) {
      for (const v of c.values) {
        if (v.kind !== 'text') continue;
        const err = this.checkValue(c.field, v.v);
        if (err && !errors.includes(err)) errors.push(err);
      }
    }
    if (errors.length > 0) throw fail(400, errors);
    return q;
  }

  private checkValue(field: string, value: string): string | undefined {
    const lower = value.toLowerCase();
    const missing = `The value '${value}' does not exist for the field '${field === 'issuetype' ? 'type' : field}'.`;
    const any = (names: string[]): boolean => names.some((n) => n.toLowerCase() === lower);
    switch (field) {
      case 'project':
        return any([...this.projects.values()].flatMap((p) => [p.key, p.name, p.id])) ? undefined : missing;
      case 'issuetype':
        return any(ISSUE_TYPES.flatMap((t) => [t.name, t.id])) ? undefined : missing;
      case 'status':
        return any(Object.entries(STATUSES).flatMap(([n, s]) => [n, s.id])) ? undefined : missing;
      case 'resolution':
        return any(RESOLUTIONS.flatMap((r) => [r.name, r.id])) ? undefined : missing;
      case 'priority':
        return any(PRIORITIES.flatMap((r) => [r.name, r.id])) ? undefined : missing;
      case 'assignee':
      case 'reporter':
        return any([...this.users.values()].flatMap((u) => [u.name, u.key, u.emailAddress, u.displayName])) ? undefined : missing;
      case 'component':
        return any([...this.projects.values()].flatMap((p) => p.components.flatMap((c) => [c.name, c.id]))) ? undefined : missing;
      case 'fixVersion':
        return any([...this.projects.values()].flatMap((p) => p.versions.flatMap((c) => [c.name, c.id]))) ? undefined : missing;
      case 'sprint':
        return any([...this.sprints.values()].flatMap((s) => [s.name, String(s.id)])) ? undefined : missing;
      case 'issuekey':
      case 'parent':
      case EPIC_LINK_FIELD: {
        if (/^\d+$/.test(value)) return undefined;
        if (!/^[A-Z][A-Z0-9_]*-\d+$/i.test(value)) return `The issue key '${value}' for field '${field === 'issuekey' ? 'key' : field}' is invalid.`;
        return this.find(value) ? undefined : `An issue with key '${value}' does not exist for field '${field === 'issuekey' ? 'key' : field}'.`;
      }
      default:
        return undefined;
    }
  }

  /** Issues matching a query and a filter, in the query's order or `dflt`. */
  private query(jql: string, validate: boolean, me: StoredUser, keep: (i: StoredIssue) => boolean, dflt: 'created' | 'rank'): StoredIssue[] {
    const q = this.parse(jql, validate);
    const ctx = { currentUser: me.name, now: this.now };
    const hits = [...this.issues.values()].filter((i) => keep(i) && matches(q.where, this.view(i), ctx));
    const order = q.orderBy.length > 0 ? q.orderBy : dflt === 'rank' ? [{ field: 'rank', dir: 'asc' as const }] : [
      { field: 'created', dir: 'desc' as const },
      { field: 'issuekey', dir: 'desc' as const },
    ];
    return sortIssues(hits, order, (i) => this.view(i));
  }

  private search(jql: string, q: Record<string, string>, fields: string | string[] | undefined, me: StoredUser): unknown {
    const validate = (q['validateQuery'] ?? 'strict') === 'strict' || q['validateQuery'] === 'true';
    const all = this.query(jql, validate, me, () => true, 'created');
    const { startAt, maxResults } = paging(q, 50);
    const want = this.selector(fields, '*navigable');
    const issues = all.slice(startAt, startAt + maxResults).map((i) => this.issueJson(i, want, false, q['expand']));
    return { expand: 'schema,names', startAt, maxResults, total: all.length, issues };
  }

  private agileIssues(keep: (i: StoredIssue) => boolean, c: Ctx): unknown {
    const validate = (c.q['validateQuery'] ?? 'true') !== 'false';
    const all = this.query(c.q['jql'] ?? '', validate, c.me, keep, 'rank');
    const { startAt, maxResults } = paging(c.q, 50);
    const want = this.selector(c.q['fields'], '*navigable');
    const issues = all.slice(startAt, startAt + maxResults).map((i) => this.issueJson(i, want, true, c.q['expand']));
    return { expand: 'schema,names', startAt, maxResults, total: all.length, issues };
  }

  // -------------------------------------------------------------- writes

  /**
   * Checks `fields` and `update` of an edit or a create and returns the changes to
   * apply, or throws Jira's 400 with every error. Nothing changes until all are valid.
   */
  private collectEdits(issue: StoredIssue, fieldsIn: unknown, updateIn: unknown, creating: boolean): (() => void)[] {
    const p = this.mustProject(issue.project);
    const errors: Record<string, string> = {};
    const apply: (() => void)[] = [];
    const cannotSet = (id: string): void => {
      errors[id] = `Field '${id}' cannot be set. It is not on the appropriate screen, or unknown.`;
    };
    const named = (list: Named[], x: unknown): Named | undefined => {
      if (!isObj(x)) return undefined;
      const name = str(x['name']);
      const id = str(x['id']);
      return list.find((n) => (name !== undefined ? n.name.toLowerCase() === name.toLowerCase() : n.id === id));
    };
    const refText = (x: unknown): string => (isObj(x) ? String(x['name'] ?? x['id'] ?? '') : String(x));

    // Each field: a check that returns its setter, or records an error.
    const setters: Record<string, (v: unknown) => (() => void) | undefined> = {
      summary: (v) => {
        if (typeof v !== 'string' || !v.trim()) return void (errors['summary'] = 'You must specify a summary of the issue.');
        return () => (issue.summary = v);
      },
      description: (v) => {
        if (v !== null && typeof v !== 'string') return void (errors['description'] = 'Operation value must be a string');
        return () => (issue.description = v === '' ? null : (v as string | null));
      },
      labels: (v) => {
        const labels = Array.isArray(v) ? v.map(String) : null;
        if (!labels) return void (errors['labels'] = 'Operation value must be an array');
        const bad = labels.find((l) => /\s/.test(l));
        if (bad !== undefined) return void (errors['labels'] = `The label '${bad}' contains spaces which is invalid.`);
        return () => (issue.labels = [...new Set(labels)]);
      },
      components: (v) => {
        const list = Array.isArray(v) ? v : [];
        const found = list.map((x) => named(p.components, x));
        const bad = found.findIndex((x) => !x);
        if (bad >= 0) {
          const x = list[bad];
          const how = isObj(x) && x['name'] === undefined ? 'id' : 'name';
          return void (errors['components'] = `Component ${how} '${refText(x)}' is not valid`);
        }
        return () => (issue.components = found.map((x) => (x as Named).name));
      },
      fixVersions: (v) => {
        const list = Array.isArray(v) ? v : [];
        const found = list.map((x) => named(p.versions, x));
        const bad = found.findIndex((x) => !x);
        if (bad >= 0) {
          const x = list[bad];
          const how = isObj(x) && x['name'] === undefined ? 'id' : 'name';
          return void (errors['fixVersions'] = `Version ${how} '${refText(x)}' is not valid`);
        }
        return () => (issue.fixVersions = found.map((x) => (x as Named).name));
      },
      priority: (v) => {
        const pr = named(PRIORITIES, v);
        if (!pr) return void (errors['priority'] = 'The priority selected is invalid.');
        return () => (issue.priority = pr.name);
      },
      duedate: (v) => {
        if (v !== null && (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v))) return void (errors['duedate'] = `Error parsing date string: ${String(v)}`);
        return () => (issue.duedate = v as string | null);
      },
      assignee: (v) => {
        const name = isObj(v) ? str(v['name']) : undefined;
        if (v === null || name === '-1') return () => (issue.assignee = null);
        const u = name ? this.users.get(name.toLowerCase()) : undefined;
        if (!u) return void (errors['assignee'] = `User '${refText(v)}' does not exist.`);
        return () => (issue.assignee = u.name);
      },
      [EPIC_LINK_FIELD]: (v) => {
        if (v === null) return () => (issue.parentId = null);
        const epic = typeof v === 'string' ? this.find(v) : undefined;
        if (!epic || epic.type !== 'Epic') return void (errors[EPIC_LINK_FIELD] = `Issue ${String(v)} is not an epic.`);
        return () => (issue.parentId = epic.id);
      },
      [SPRINT_FIELD]: (v) => {
        if (v === null) return () => this.putInSprint(issue, null);
        const s = typeof v === 'number' ? this.sprints.get(v) : undefined;
        if (!s || s.state === 'closed') return void (errors[SPRINT_FIELD] = `Sprint with id ${String(v)} does not exist or is closed.`);
        return () => this.putInSprint(issue, s.id);
      },
      customfield_10100: (v) => {
        if (v !== null && typeof v !== 'number') return void (errors['customfield_10100'] = 'Operation value must be a number');
        return () => (issue.custom['customfield_10100'] = v);
      },
      customfield_10200: (v) => {
        if (v !== null && typeof v !== 'string') return void (errors['customfield_10200'] = 'Operation value must be a string');
        return () => (issue.custom['customfield_10200'] = v);
      },
    };
    if (creating) {
      setters['reporter'] = (v) => {
        const name = isObj(v) ? str(v['name']) : undefined;
        const u = name ? this.users.get(name.toLowerCase()) : undefined;
        if (!u) return void (errors['reporter'] = `User '${refText(v)}' does not exist.`);
        return () => (issue.reporter = u.name);
      };
    }

    const fields = isObj(fieldsIn) ? fieldsIn : {};
    for (const [id, v] of Object.entries(fields)) {
      if (creating && ['project', 'issuetype', 'parent'].includes(id)) continue;
      const set = setters[id] ?? (id in issue.custom ? (x: unknown) => () => (issue.custom[id] = x) : undefined);
      if (!set) {
        cannotSet(id);
        continue;
      }
      const f = set(v);
      if (f) apply.push(f);
    }

    // `update`: per field a list of operations {add | remove | set | edit}.
    const update = isObj(updateIn) ? updateIn : {};
    for (const [id, opsIn] of Object.entries(update)) {
      const ops = Array.isArray(opsIn) ? opsIn.filter(isObj) : [];
      if (id === 'comment') {
        for (const op of ops) {
          const body = isObj(op['add']) ? str(op['add']['body']) : undefined;
          if (!body) errors['comment'] = 'Comment body can not be empty!';
          else apply.push(() => void this.addComment(issue, this.signedInAs ?? 'anonymous', body));
        }
        continue;
      }
      const list = id === 'labels' || id === 'components' || id === 'fixVersions';
      if (!list && !setters[id]) {
        cannotSet(id);
        continue;
      }
      for (const op of ops) {
        if ('set' in op) {
          const f = setters[id]?.(op['set']);
          if (f) apply.push(f);
        } else if (list && ('add' in op || 'remove' in op)) {
          // Apply against the value at that point, so several operations compose.
          const adding = 'add' in op;
          const item = adding ? op['add'] : op['remove'];
          if (adding && id === 'labels' && (typeof item !== 'string' || /\s/.test(item))) {
            errors['labels'] = `The label '${String(item)}' contains spaces which is invalid.`;
            continue;
          }
          if (adding && id !== 'labels' && !named(id === 'components' ? p.components : p.versions, item)) {
            errors[id] = `${id === 'components' ? 'Component' : 'Version'} name '${refText(item)}' is not valid`;
            continue;
          }
          apply.push(() => {
            const current =
              id === 'labels'
                ? issue.labels
                : (id === 'components' ? issue.components : issue.fixVersions).map((name) => ({ name }));
            const same = (x: unknown): boolean =>
              id === 'labels' ? x === item : isObj(x) && isObj(item) && String(x['name']).toLowerCase() === refText(item).toLowerCase();
            const next = adding ? [...current, item] : current.filter((x) => !same(x));
            const f = setters[id]?.(next);
            f?.();
          });
        } else {
          errors[id] = `Unsupported operation on field '${id}'.`;
        }
      }
    }
    if (Object.keys(errors).length > 0) throw fail(400, [], errors);
    return apply;
  }

  private editIssue(issue: StoredIssue, c: Ctx): JiraResponse {
    const b = isObj(c.body) ? c.body : {};
    const apply = this.collectEdits(issue, b['fields'], b['update'], false);
    for (const f of apply) f();
    this.touch(issue);
    return noContent();
  }

  private createIssue(c: Ctx): JiraResponse {
    const b = isObj(c.body) ? c.body : {};
    const f = isObj(b['fields']) ? b['fields'] : {};
    const errors: Record<string, string> = {};
    const pRef = isObj(f['project']) ? f['project'] : undefined;
    const p = pRef ? this.findProject(String(pRef['key'] ?? pRef['id'] ?? '')) : undefined;
    if (!p) errors['project'] = pRef ? 'valid project is required' : 'project is required';
    const tRef = isObj(f['issuetype']) ? f['issuetype'] : undefined;
    const type = tRef ? ISSUE_TYPES.find((t) => (tRef['name'] !== undefined ? t.name.toLowerCase() === String(tRef['name']).toLowerCase() : t.id === String(tRef['id']))) : undefined;
    if (!type) errors['issuetype'] = tRef ? 'valid issue type is required' : 'issue type is required';
    if (typeof f['summary'] !== 'string' || !f['summary'].trim()) errors['summary'] = 'You must specify a summary of the issue.';
    const parentRef = isObj(f['parent']) ? f['parent'] : undefined;
    const parent = parentRef ? this.find(String(parentRef['key'] ?? parentRef['id'] ?? '')) : undefined;
    if (parentRef && !parent) errors['parent'] = 'Could not find issue by id or key.';
    if (Object.keys(errors).length > 0) throw fail(400, [], errors);
    if (type?.subtask && !parent) throw fail(400, ['Issue type is a sub-task but parent issue key or id not specified.']);
    if (!p || !type) throw fail(400, []);

    // A draft, edited with the same checks as an edit, stored only when all pass.
    const now = new Date(this.now);
    const draft: StoredIssue = {
      id: '',
      key: '',
      formerKeys: [],
      project: p.key,
      type: type.name,
      summary: '',
      description: null,
      status: 'To Do',
      resolution: null,
      resolutionDate: null,
      priority: 'Medium',
      labels: [],
      components: [],
      fixVersions: [],
      assignee: null,
      reporter: c.me.name,
      creator: c.me.name,
      parentId: parent?.id ?? null,
      sprintIds: [],
      custom: {},
      duedate: null,
      created: now,
      updated: now,
      comments: [],
      worklogs: [],
    };
    const apply = this.collectEdits(draft, f, b['update'], true);
    draft.id = String(this.seq.issue++);
    draft.key = `${p.key}-${p.nextNumber++}`;
    this.issues.set(draft.id, draft);
    this.rankOrder.push(draft.id);
    for (const fn of apply) fn();
    return ok({ id: draft.id, key: draft.key, self: `${this.baseUrl}/rest/api/2/issue/${draft.id}` }, 201);
  }

  private deleteIssue(issue: StoredIssue, deleteSubtasks: boolean): JiraResponse {
    const subtasks = this.children(issue).filter((c) => this.typeOf(c).subtask);
    if (subtasks.length > 0 && !deleteSubtasks) {
      throw fail(400, [`The issue '${issue.key}' has subtasks.  You must specify the 'deleteSubtasks' parameter to delete this issue and all its subtasks.`]);
    }
    for (const i of [issue, ...subtasks]) {
      this.issues.delete(i.id);
      this.rankOrder = this.rankOrder.filter((id) => id !== i.id);
      for (let n = this.links.length - 1; n >= 0; n--) {
        const l = this.links[n];
        if (l && (l.sourceId === i.id || l.destId === i.id)) this.links.splice(n, 1);
      }
    }
    for (const child of this.children(issue)) child.parentId = null; // stories of a deleted epic
    return noContent();
  }

  private listComments(issue: StoredIssue, q: Record<string, string>): JiraResponse {
    const total = issue.comments.length;
    const { startAt, maxResults } = paging(q, total);
    const comments = issue.comments.slice(startAt, startAt + maxResults).map((c) => this.commentJson(issue, c));
    return ok({ startAt, maxResults, total, comments });
  }

  private doTransition(issue: StoredIssue, c: Ctx): JiraResponse {
    const b = isObj(c.body) ? c.body : {};
    const id = isObj(b['transition']) ? String(b['transition']['id'] ?? '') : '';
    if (!id) throw fail(400, ["Missing 'transition' identifier"]);
    const t = TRANSITIONS.find((x) => x.id === id && x.from.includes(issue.status));
    if (!t) throw fail(400, [`Transition id '${id}' is not valid for this issue.`]);
    const fields = isObj(b['fields']) ? b['fields'] : {};
    let resolution = t.to === 'Done' ? 'Done' : null;
    for (const [fid, v] of Object.entries(fields)) {
      if (fid === 'resolution' && t.to === 'Done') {
        const r = isObj(v) ? RESOLUTIONS.find((x) => (v['name'] !== undefined ? x.name === v['name'] : x.id === String(v['id']))) : undefined;
        if (!r) throw fail(400, [], { resolution: 'The resolution selected is invalid.' });
        resolution = r.name;
      } else {
        throw fail(400, [], { [fid]: `Field '${fid}' cannot be set. It is not on the appropriate screen, or unknown.` });
      }
    }
    const comments = isObj(b['update']) && Array.isArray(b['update']['comment']) ? b['update']['comment'] : [];
    issue.status = t.to;
    issue.resolution = resolution;
    issue.resolutionDate = resolution ? new Date(this.now) : null;
    for (const op of comments) {
      const body = isObj(op) && isObj(op['add']) ? str(op['add']['body']) : undefined;
      if (body) this.addComment(issue, c.me.name, body);
    }
    this.touch(issue);
    return noContent();
  }

  private addWorklog(issue: StoredIssue, c: Ctx): JiraResponse {
    const b = isObj(c.body) ? c.body : {};
    let seconds: number | null = null;
    if (typeof b['timeSpentSeconds'] === 'number') seconds = b['timeSpentSeconds'];
    else if (typeof b['timeSpent'] === 'string') seconds = parseDuration(b['timeSpent']);
    else throw fail(400, [], { timeLogged: 'You must indicate the time spent working.' });
    if (seconds === null || seconds <= 0) throw fail(400, [], { timeLogged: 'Invalid time duration entered.' });
    let started = new Date(this.now);
    if (b['started'] !== undefined) {
      const s = typeof b['started'] === 'string' ? Date.parse(b['started'].replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : NaN;
      if (Number.isNaN(s)) throw fail(400, [], { started: 'Invalid start time.' });
      started = new Date(s);
    }
    const w: StoredWorklog = { id: String(this.seq.worklog++), author: c.me.name, comment: str(b['comment']) ?? '', started, seconds, created: new Date(this.now) };
    issue.worklogs.push(w);
    this.touch(issue);
    return ok(this.worklogJson(issue, w), 201);
  }

  private assignable(q: Record<string, string>): JiraResponse {
    if (!q['issueKey'] && !q['project']) throw fail(400, ["The 'project' or 'issueKey' parameter is required."]);
    if (q['issueKey']) this.issueOr404(q['issueKey']);
    if (q['project']) this.projectOr404(q['project']);
    const needle = (q['username'] ?? '').toLowerCase();
    const users = [...this.users.values()].filter(
      (u) => !needle || [u.name, u.emailAddress, ...u.displayName.split(/\s+/)].some((s) => s.toLowerCase().startsWith(needle)),
    );
    const { startAt, maxResults } = paging(q, 50);
    return ok(users.slice(startAt, startAt + maxResults).map((u) => this.userJson(u.name)));
  }

  private createMetaTypes(projectKey: string | undefined): JiraResponse {
    this.projectOr404(projectKey);
    return ok({ maxResults: 50, startAt: 0, total: ISSUE_TYPES.length, isLast: true, values: ISSUE_TYPES.map((t) => this.typeJson(t)) });
  }

  private createMetaFields(projectKey: string | undefined, typeId: string | undefined): JiraResponse {
    const p = this.projectOr404(projectKey);
    const t = ISSUE_TYPES.find((x) => x.id === typeId);
    if (!t) throw fail(404, [`Issue type with id '${typeId}' does not exist.`]);
    const def = (fieldId: string, required: boolean, allowedValues?: unknown[]): unknown => {
      const f = FIELDS.find((x) => x.id === fieldId);
      return {
        required,
        schema: f?.schema,
        name: f?.name ?? fieldId,
        fieldId,
        hasDefaultValue: fieldId === 'priority',
        operations: ['set'],
        ...(allowedValues ? { allowedValues } : {}),
      };
    };
    const values = [
      def('project', true, [this.projectJson(p)]),
      def('issuetype', true, [this.typeJson(t)]),
      def('summary', true),
      ...(t.subtask ? [def('parent', true)] : []),
      def('description', false),
      def('priority', false, PRIORITIES.map((x) => this.priorityJson(x.name))),
      def('labels', false),
      def('components', false, p.components.map((c) => this.componentJson(p, c))),
      def('fixVersions', false, p.versions.map((v) => this.versionJson(p, v))),
      def('assignee', false),
      def('reporter', true),
      def('duedate', false),
      ...(!t.subtask && t.name !== 'Epic' ? [def(EPIC_LINK_FIELD, false)] : []),
      ...(!t.subtask ? [def(SPRINT_FIELD, false)] : []),
      def('customfield_10100', false),
      def('customfield_10200', false),
    ];
    return ok({ maxResults: values.length, startAt: 0, total: values.length, isLast: true, values });
  }

  private createLink(c: Ctx): JiraResponse {
    const b = isObj(c.body) ? c.body : {};
    const tRef = isObj(b['type']) ? b['type'] : {};
    const type = LINK_TYPES.find((t) => (tRef['name'] !== undefined ? t.name.toLowerCase() === String(tRef['name']).toLowerCase() : t.id === String(tRef['id'])));
    if (!type) throw fail(404, [`No issue link type with name '${String(tRef['name'] ?? tRef['id'])}' found.`]);
    const ref = (x: unknown): StoredIssue => this.issueOr404(isObj(x) ? String(x['key'] ?? x['id'] ?? '') : undefined);
    // Jira's quirk: `inwardIssue` is the link's source (it "blocks"), `outwardIssue` its destination.
    const source = ref(b['inwardIssue']);
    const dest = ref(b['outwardIssue']);
    const l: StoredLink = { id: String(this.seq.link++), type, sourceId: source.id, destId: dest.id };
    this.links.push(l);
    const comment = isObj(b['comment']) ? str(b['comment']['body']) : undefined;
    if (comment) this.addComment(source, c.me.name, comment);
    this.touch(source);
    this.touch(dest);
    return { status: 201, json: undefined, headers: { Location: `${this.baseUrl}/rest/api/2/issueLink/${l.id}` } };
  }

  private listBoards(q: Record<string, string>): JiraResponse {
    const pk = q['projectKeyOrId'];
    const proj = pk ? this.findProject(pk) : undefined;
    const name = q['name']?.toLowerCase();
    const all = [...this.boards.values()].filter(
      (b) => (!pk || (proj !== undefined && b.projectKeys.includes(proj.key))) && (!name || b.name.toLowerCase().includes(name)) && (!q['type'] || q['type'] === 'scrum'),
    );
    const { startAt, maxResults } = paging(q, 50);
    const values = all.slice(startAt, startAt + maxResults).map((b) => this.boardJson(b));
    return ok({ maxResults, startAt, total: all.length, isLast: startAt + values.length >= all.length, values });
  }

  /** Puts an issue in a sprint (null: the backlog). A closed sprint stays in its history. */
  private putInSprint(issue: StoredIssue, sprintId: number | null): void {
    issue.sprintIds = issue.sprintIds.filter((id) => this.sprints.get(id)?.state === 'closed');
    if (sprintId !== null) issue.sprintIds.push(sprintId);
    this.touch(issue);
  }

  /** The issues of a body `{ issues: [key…] }`; all must exist. */
  private issueList(body: unknown): StoredIssue[] {
    const keys = isObj(body) && Array.isArray(body['issues']) ? body['issues'].map(String) : [];
    if (keys.length === 0) throw fail(400, ['issues: must not be empty']);
    if (keys.length > 50) throw fail(400, ['issues: Cannot handle more than 50 issues at once.']);
    return keys.map((k) => {
      const i = this.find(k);
      if (!i) throw fail(400, [`Issue does not exist or you do not have permission to see it: ${k}`]);
      return i;
    });
  }

  /** Ranks `issues` before or after another issue, if the body says so. */
  private rankIfAsked(body: unknown): boolean {
    if (!isObj(body)) return false;
    const before = str(body['rankBeforeIssue']);
    const after = str(body['rankAfterIssue']);
    if (!before && !after) return false;
    const moving = this.issueList(body);
    const anchor = this.find((before ?? after) as string);
    if (!anchor) throw fail(400, [`Issue does not exist or you do not have permission to see it: ${before ?? after}`]);
    const ids = moving.map((i) => i.id).filter((id) => id !== anchor.id);
    this.rankOrder = this.rankOrder.filter((id) => !ids.includes(id));
    const at = this.rankOrder.indexOf(anchor.id) + (before ? 0 : 1);
    this.rankOrder.splice(at, 0, ...ids);
    for (const i of moving) this.touch(i);
    return true;
  }
}

// ---------------------------------------------------------------- helpers

function fieldJson(f: FieldDef): unknown {
  return {
    id: f.id,
    name: f.name,
    custom: f.custom,
    orderable: f.orderable,
    navigable: f.navigable,
    searchable: f.id !== 'worklog' && f.id !== 'issuelinks',
    clauseNames: f.clauseNames,
    ...(f.schema ? { schema: f.schema } : {}),
  };
}

function paging(q: Record<string, string>, dfltMax: number): { startAt: number; maxResults: number } {
  const startAt = Math.max(0, Number.parseInt(q['startAt'] ?? '0', 10) || 0);
  const raw = q['maxResults'];
  const n = raw === undefined ? dfltMax : Number.parseInt(raw, 10);
  const maxResults = Number.isNaN(n) || n < 0 ? dfltMax : Math.min(n, 1000);
  return { startAt, maxResults };
}

// Jira's durations: 1w = 5d, 1d = 8h.
const UNIT_SECONDS: Record<string, number> = { w: 5 * 8 * 3600, d: 8 * 3600, h: 3600, m: 60 };

function parseDuration(s: string): number | null {
  const parts = s.trim().split(/\s+/);
  let total = 0;
  for (const p of parts) {
    const m = /^(\d+(?:\.\d+)?)([wdhm])$/.exec(p);
    if (!m) return null;
    total += Number(m[1]) * (UNIT_SECONDS[m[2] as string] ?? 0);
  }
  return Math.round(total);
}

function formatDuration(seconds: number): string {
  const out: string[] = [];
  let rest = seconds;
  for (const u of ['w', 'd', 'h', 'm']) {
    const size = UNIT_SECONDS[u] ?? 1;
    const n = Math.floor(rest / size);
    if (n > 0) out.push(`${n}${u}`);
    rest -= n * size;
  }
  return out.join(' ') || '0m';
}
