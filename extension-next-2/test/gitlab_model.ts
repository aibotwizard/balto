// A small GitLab in memory, for tests. It answers the REST requests extension-next makes, in the
// shapes of the recorded answers in test/fixtures/gitlab-latest. Unit tests call it as the
// transport; the end-to-end stub server (e2e/gitlab-stub) serves it over HTTP.
// It is a test double: it knows only what Balto asks, and refuses everything else with 404.

export type ModelUser = { id: number; username: string; name: string; bot?: boolean };
export type ModelReviewer = { userId: number; state: 'unreviewed' | 'reviewed' | 'requested_changes' | 'approved'; createdAt: string };
/** A note. `discussionId` puts it in a thread that can be resolved (UC-09 A6); without one it is a discussion of its own. */
export type ModelNote = { id: number; body: string; system: boolean; createdAt: string; authorId: number; discussionId?: string; resolvable?: boolean; resolved?: boolean };
export type ModelMr = {
  projectId: number;
  iid: number;
  title: string;
  description: string;
  authorId: number;
  assigneeIds: number[];
  reviewers: ModelReviewer[];
  draft: boolean;
  state: 'opened' | 'merged' | 'closed';
  pipeline: 'success' | 'failed' | 'running' | null;
  approvedBy: { userId: number; at: string }[];
  approvalsLeft: number;
  labels: string[];
  sourceBranch: string;
  /** Null: the project's default branch. Another MR's source branch: this MR follows it. */
  targetBranch?: string | null;
  hasConflicts: boolean;
  createdAt: string;
  updatedAt: string;
  notes: ModelNote[];
};
export type ModelFile = { content: string; blobId: string; commitId: string };
export type ModelProject = {
  id: number;
  path: string;
  name: string;
  namespaceId: number;
  defaultBranch: string;
  topics: string[];
  members: { userId: number; accessLevel: number }[];
  branches: Record<string, Record<string, ModelFile>>;
  /** Archived in GitLab: read-only, its open MRs can be neither merged nor closed. */
  archived?: boolean;
};
export type ModelGroup = { id: number; fullPath: string; name: string; members: { userId: number; accessLevel: number }[] };

export type ModelRequest = { method: string; path: string; body?: Record<string, unknown> };
export type ModelAnswer = { status: number; body: unknown; headers?: Record<string, string> };

export class GitLabModel {
  users: ModelUser[] = [];
  groups: ModelGroup[] = [];
  projects: ModelProject[] = [];
  mrs: ModelMr[] = [];
  signedInAs: number | null = null;
  version = '18.6.0';
  /** A GitLab whose project record does not say whether it is archived. */
  omitArchived = false;
  /** Every request, in order, for tests that check what Balto asked. */
  log: ModelRequest[] = [];
  private seq = 1000;

  constructor(
    readonly base: string,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  // ---- set-up helpers ----

  user(username: string, name: string, extra: Partial<ModelUser> = {}): ModelUser {
    const user = { id: this.users.length + 1, username, name, ...extra };
    this.users.push(user);
    return user;
  }

  group(fullPath: string, members: [ModelUser, number][]): ModelGroup {
    const group = { id: 500 + this.groups.length, fullPath, name: fullPath.split('/').pop() ?? fullPath, members: members.map(([u, level]) => ({ userId: u.id, accessLevel: level })) };
    this.groups.push(group);
    return group;
  }

  project(path: string, members: [ModelUser, number][], extra: Partial<ModelProject> = {}): ModelProject {
    const group = this.groups.find((g) => path.startsWith(`${g.fullPath}/`));
    const project: ModelProject = {
      id: 100 + this.projects.length,
      path,
      name: path.split('/').pop() ?? path,
      namespaceId: group?.id ?? 0,
      defaultBranch: 'main',
      topics: [],
      members: members.map(([u, level]) => ({ userId: u.id, accessLevel: level })),
      branches: { main: {} },
      ...extra,
    };
    this.projects.push(project);
    return project;
  }

  mr(project: ModelProject, iid: number, author: ModelUser, values: Partial<ModelMr> = {}): ModelMr {
    const at = values.createdAt ?? this.now();
    const mr: ModelMr = {
      projectId: project.id,
      iid,
      title: `MR ${iid}`,
      description: '',
      authorId: author.id,
      assigneeIds: [author.id],
      reviewers: [],
      draft: false,
      state: 'opened',
      pipeline: 'success',
      approvedBy: [],
      approvalsLeft: 1,
      labels: [],
      sourceBranch: `feature-${iid}`,
      hasConflicts: false,
      createdAt: at,
      updatedAt: at,
      notes: [],
      ...values,
    };
    this.mrs.push(mr);
    return mr;
  }

  /** As GitLab does when the author asks someone for a review. */
  requestReview(mr: ModelMr, by: ModelUser, reviewer: ModelUser, at = this.now()): void {
    mr.reviewers = [...mr.reviewers.filter((r) => r.userId !== reviewer.id), { userId: reviewer.id, state: 'unreviewed', createdAt: at }];
    this.note(mr, by, `requested review from @${reviewer.username}`, at);
  }

  approve(mr: ModelMr, by: ModelUser, at = this.now()): void {
    mr.approvedBy.push({ userId: by.id, at });
    mr.approvalsLeft = Math.max(0, mr.approvalsLeft - 1);
    const reviewer = mr.reviewers.find((r) => r.userId === by.id);
    if (reviewer) reviewer.state = 'approved';
    this.note(mr, by, 'approved this merge request', at);
  }

  requestChanges(mr: ModelMr, by: ModelUser, at = this.now()): void {
    const reviewer = mr.reviewers.find((r) => r.userId === by.id);
    if (reviewer) reviewer.state = 'requested_changes';
    this.note(mr, by, 'requested changes', at);
  }

  note(mr: ModelMr, by: ModelUser, body: string, at = this.now(), system = true): void {
    mr.notes.push({ id: (this.seq += 1), body, system, createdAt: at, authorId: by.id });
    mr.updatedAt = at;
  }

  /** A thread that can be resolved, started by `by` on the MR, as a comment on the overview or on a line. Returns its id. */
  thread(mr: ModelMr, by: ModelUser, body: string, at = this.now()): string {
    const discussionId = `d${(this.seq += 1).toString(16)}`;
    mr.notes.push({ id: (this.seq += 1), body, system: false, createdAt: at, authorId: by.id, discussionId, resolvable: true, resolved: false });
    mr.updatedAt = at;
    return discussionId;
  }

  reply(mr: ModelMr, discussionId: string, by: ModelUser, body: string, at = this.now()): void {
    mr.notes.push({ id: (this.seq += 1), body, system: false, createdAt: at, authorId: by.id, discussionId, resolvable: true, resolved: false });
    mr.updatedAt = at;
  }

  /** As GitLab does when someone resolves a thread: every note of it is resolved. GitLab is assumed to touch the MR's `updated_at`. */
  resolve(mr: ModelMr, discussionId: string, resolved = true, at = this.now()): void {
    for (const n of mr.notes) if (n.discussionId === discussionId) n.resolved = resolved;
    mr.updatedAt = at;
  }

  /** Every commit of every project, oldest first: the history GitLab keeps of the team space's files. */
  commits: { projectId: number; id: string; branch: string; path: string; file: ModelFile; at: string }[] = [];

  putFile(project: ModelProject, branch: string, path: string, content: string): ModelFile {
    const file = { content, blobId: `blob${(this.seq += 1)}`, commitId: `commit${(this.seq += 1)}` };
    project.branches[branch] = { ...(project.branches[branch] ?? {}), [path]: file };
    this.commits.push({ projectId: project.id, id: file.commitId, branch, path, file, at: this.now() });
    return file;
  }

  /** A file as it was at a commit, the way GitLab answers `ref=<commit id>`. */
  fileAt(project: ModelProject, ref: string, path: string): ModelFile | undefined {
    const index = this.commits.findIndex((c) => c.projectId === project.id && c.id === ref);
    if (index < 0) return undefined;
    return this.commits.slice(0, index + 1).filter((c) => c.projectId === project.id && c.path === path).pop()?.file;
  }

  // ---- the REST interface ----

  handle(request: ModelRequest): ModelAnswer {
    this.log.push(request);
    const url = new URL(request.path, 'http://model');
    const path = url.pathname;
    const q = url.searchParams;
    const me = this.users.find((u) => u.id === this.signedInAs) ?? null;
    if (!path.startsWith('/api/v4/')) return notFound();
    if (path === '/api/v4/version') return ok({ version: this.version, revision: 'model' });
    if (!me) return { status: 401, body: { message: '401 Unauthorized' } };

    const route = path.slice('/api/v4'.length);
    let m: RegExpExecArray | null;
    if (request.method === 'GET') {
      if (route === '/user') return ok(this.userJson(me));
      if ((m = /^\/users\/(\d+)$/.exec(route))) {
        const user = this.users.find((u) => u.id === Number(m?.[1]));
        return user ? ok({ ...this.userJson(user), bot: Boolean(user.bot) }) : notFound();
      }
      if (route === '/users') return ok(this.users.filter((u) => u.username === q.get('username')).map((u) => this.userJson(u)));
      if (route === '/merge_requests') {
        const reviewer = q.get('reviewer_username');
        const author = q.get('author_username');
        // As GitLab: MRs of archived projects are listed unless `non_archived=true` is asked.
        const live = (mr: ModelMr) => q.get('non_archived') !== 'true' || !this.projects.find((p) => p.id === mr.projectId)?.archived;
        const list = this.mrs.filter((mr) => mr.state === (q.get('state') ?? 'opened') && this.canSee(me, mr.projectId) && live(mr)).filter((mr) => {
          if (reviewer) return mr.reviewers.some((r) => this.users.find((u) => u.id === r.userId)?.username === reviewer);
          if (author) return this.users.find((u) => u.id === mr.authorId)?.username === author;
          return true;
        });
        return this.page(list.map((mr) => this.mrJson(mr)), q);
      }
      if (route === '/projects') {
        const topic = q.get('topic');
        const list = this.projects.filter((p) => (!topic || p.topics.includes(topic)) && this.canSee(me, p.id));
        return this.page(list.map((p) => this.projectJson(p)), q);
      }
      if (route === '/groups') {
        const min = Number(q.get('min_access_level') ?? 0);
        return this.page(this.groups.filter((g) => g.members.some((x) => x.userId === me.id && x.accessLevel >= min)).map((g) => ({ id: g.id, full_path: g.fullPath, name: g.name })), q);
      }
      if ((m = /^\/groups\/(\d+)\/projects$/.exec(route))) {
        const group = this.groups.find((g) => g.id === Number(m?.[1]));
        if (!group) return notFound();
        return this.page(this.projects.filter((p) => p.path.startsWith(`${group.fullPath}/`)).map((p) => this.projectJson(p)), q);
      }
    }

    if ((m = /^\/projects\/([^/]+)(\/.*)?$/.exec(route))) {
      const project = this.findProject(decodeURIComponent(m[1] ?? ''));
      const rest = m[2] ?? '';
      if (!project || !this.canSee(me, project.id)) return notFound();
      return this.projectRoute(me, project, rest, request, q);
    }
    if (route === '/projects' && request.method === 'POST') return this.createProject(me, request.body ?? {});
    return notFound();
  }

  private projectRoute(me: ModelUser, project: ModelProject, rest: string, request: ModelRequest, q: URLSearchParams): ModelAnswer {
    let m: RegExpExecArray | null;
    const level = this.levelOf(me, project);
    if (request.method === 'GET') {
      if (rest === '') return ok(this.projectJson(project));
      if (rest === '/merge_requests') return this.page(this.mrs.filter((mr) => mr.projectId === project.id && mr.state === (q.get('state') ?? 'opened')).map((mr) => this.mrJson(mr)), q);
      if (rest === '/members/all') {
        // As GitLab: direct members and the members of the groups above, each with their highest level.
        const ids = new Set([...project.members.map((x) => x.userId), ...this.groups.filter((g) => project.path.startsWith(`${g.fullPath}/`)).flatMap((g) => g.members.map((x) => x.userId))]);
        return this.page([...ids].map((id) => { const user = this.users.find((u) => u.id === id) as ModelUser; return { ...this.userJson(user), access_level: this.levelOf(user, project), state: 'active' }; }), q);
      }
      if ((m = /^\/merge_requests\/(\d+)(\/[a-z]+)?$/.exec(rest))) {
        const mr = this.mrs.find((x) => x.projectId === project.id && x.iid === Number(m?.[1]));
        if (!mr) return notFound();
        const part = m[2] ?? '';
        if (part === '') return ok(this.mrJson(mr));
        if (part === '/reviewers') return ok(mr.reviewers.map((r) => ({ user: this.userJson(this.users.find((u) => u.id === r.userId) as ModelUser), state: r.state, created_at: r.createdAt })));
        if (part === '/approvals') return ok({ approvals_left: mr.approvalsLeft, approved_by: mr.approvedBy.map((a) => ({ user: this.userJson(this.users.find((u) => u.id === a.userId) as ModelUser), approved_at: a.at })) });
        if (part === '/notes') return this.page(mr.notes.map((n) => this.noteJson(n)), q);
        if (part === '/discussions') {
          // As GitLab: a thread holds its notes; every other note is a discussion of its own, which cannot be resolved.
          const threads = new Map<string, ModelNote[]>();
          for (const n of mr.notes) {
            const id = n.discussionId ?? `i${n.id.toString(16)}`;
            threads.set(id, [...(threads.get(id) ?? []), n]);
          }
          return this.page([...threads.entries()].map(([id, notes]) => ({ id, individual_note: !notes[0]?.discussionId, notes: notes.map((n) => this.noteJson(n)) })), q);
        }
        return notFound();
      }
      if ((m = /^\/repository\/files\/([^/]+)$/.exec(rest))) {
        const ref = q.get('ref') ?? project.defaultBranch;
        const filePath = decodeURIComponent(m[1] ?? '');
        const file = project.branches[ref]?.[filePath] ?? this.fileAt(project, ref, filePath);
        if (!file) return notFound();
        return ok({ file_path: decodeURIComponent(m[1] ?? ''), encoding: 'base64', content: toBase64(file.content), blob_id: file.blobId, last_commit_id: file.commitId });
      }
      if (rest === '/repository/commits') {
        const branch = q.get('ref_name') ?? project.defaultBranch;
        const filePath = q.get('path');
        const list = this.commits.filter((c) => c.projectId === project.id && c.branch === branch && (!filePath || c.path === filePath)).reverse();
        return ok(list.slice(0, Number(q.get('per_page') ?? 20)).map((c) => ({ id: c.id, committed_date: c.at, created_at: c.at, title: `Change ${c.path}` })));
      }
      if (rest === '/repository/tree') {
        const branch = project.branches[q.get('ref') ?? project.defaultBranch];
        if (!branch) return notFound();
        const dir = q.get('path') ?? '';
        const entries = Object.entries(branch).filter(([p]) => (dir ? p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes('/') : !p.includes('/')));
        return this.page(entries.map(([p, f]) => ({ id: f.blobId, name: p.split('/').pop(), type: 'blob', path: p })), q);
      }
      return notFound();
    }

    const body = request.body ?? {};
    if (request.method === 'PUT' && (m = /^\/merge_requests\/(\d+)$/.exec(rest))) {
      const mr = this.mrs.find((x) => x.projectId === project.id && x.iid === Number(m?.[1]));
      if (!mr) return notFound();
      if (level < 30 && mr.authorId !== me.id) return forbidden('You are not allowed to change reviewers of this merge request.');
      const ids = (body.reviewer_ids as number[]) ?? [];
      const at = this.now();
      const added = ids.filter((id) => !mr.reviewers.some((r) => r.userId === id));
      const removed = mr.reviewers.filter((r) => !ids.includes(r.userId));
      mr.reviewers = [...mr.reviewers.filter((r) => ids.includes(r.userId)), ...added.map((userId) => ({ userId, state: 'unreviewed' as const, createdAt: at }))];
      for (const id of added) this.note(mr, me, `requested review from @${this.users.find((u) => u.id === id)?.username}`, at);
      for (const r of removed) this.note(mr, me, `removed review request for @${this.users.find((u) => u.id === r.userId)?.username}`, at);
      mr.updatedAt = at;
      return ok(this.mrJson(mr));
    }
    if ((m = /^\/repository\/files\/([^/]+)$/.exec(rest)) && (request.method === 'POST' || request.method === 'PUT')) {
      const filePath = decodeURIComponent(m[1] ?? '');
      const branchName = String(body.branch ?? '');
      const branch = project.branches[branchName];
      if (!branch) return { status: 400, body: { message: 'You can only create or edit files when you are on a branch' } };
      const needed = branchName === project.defaultBranch ? 40 : 30;
      if (level < needed) return forbidden('You are not allowed to push into this branch');
      const existing = branch[filePath];
      if (request.method === 'POST' && existing) return { status: 400, body: { message: 'A file with this name already exists' } };
      if (request.method === 'PUT') {
        if (!existing) return { status: 400, body: { message: 'A file with this name doesn\'t exist' } };
        if (body.last_commit_id !== existing.commitId) return { status: 400, body: { message: 'You are attempting to update a file that has changed since you started editing it.' } };
      }
      this.putFile(project, branchName, filePath, String(body.content ?? ''));
      return { status: request.method === 'POST' ? 201 : 200, body: { file_path: filePath, branch: branchName } };
    }
    if (request.method === 'POST' && rest === '/repository/branches') {
      if (level < 30) return forbidden('You are not allowed to push into this branch');
      const from = project.branches[String(body.ref ?? '')];
      if (!from) return { status: 400, body: { message: 'Invalid reference name' } };
      if (project.branches[String(body.branch)]) return { status: 400, body: { message: 'Branch already exists' } };
      project.branches[String(body.branch)] = { ...from };
      return { status: 201, body: { name: body.branch } };
    }
    return notFound();
  }

  private createProject(me: ModelUser, body: Record<string, unknown>): ModelAnswer {
    const group = this.groups.find((g) => g.id === Number(body.namespace_id));
    if (!group) return notFound();
    if (!group.members.some((x) => x.userId === me.id && x.accessLevel >= 40)) return forbidden('You are not allowed to create projects in this group.');
    const path = `${group.fullPath}/${String(body.path)}`;
    if (this.projects.some((p) => p.path === path)) return { status: 400, body: { message: { path: ['has already been taken'] } } };
    const project = this.project(path, [[me, 50]], { name: String(body.name), namespaceId: group.id, topics: (body.topics as string[]) ?? [] });
    // Members of the group are members of its projects.
    for (const x of group.members) if (x.userId !== me.id) project.members.push(x);
    this.putFile(project, 'main', 'README.md', `# ${String(body.name)}`);
    return { status: 201, body: this.projectJson(project) };
  }

  private canSee(me: ModelUser, projectId: number): boolean {
    const project = this.projects.find((p) => p.id === projectId);
    return Boolean(project && (project.members.some((x) => x.userId === me.id) || this.groups.some((g) => project.path.startsWith(`${g.fullPath}/`) && g.members.some((x) => x.userId === me.id))));
  }

  private levelOf(me: ModelUser, project: ModelProject): number {
    const direct = project.members.find((x) => x.userId === me.id)?.accessLevel ?? 0;
    const inherited = Math.max(0, ...this.groups.filter((g) => project.path.startsWith(`${g.fullPath}/`)).map((g) => g.members.find((x) => x.userId === me.id)?.accessLevel ?? 0));
    return Math.max(direct, inherited);
  }

  private findProject(idOrPath: string): ModelProject | undefined {
    return this.projects.find((p) => String(p.id) === idOrPath || p.path === idOrPath);
  }

  private page(items: unknown[], q: URLSearchParams): ModelAnswer {
    const per = Number(q.get('per_page') ?? 20);
    const page = Number(q.get('page') ?? 1);
    const slice = items.slice((page - 1) * per, page * per);
    const next = page * per < items.length ? String(page + 1) : '';
    return { status: 200, body: slice, headers: { 'x-next-page': next, 'x-total': String(items.length) } };
  }

  private noteJson(n: ModelNote) {
    const resolvable = n.resolvable ?? false;
    return { id: n.id, type: n.discussionId ? 'DiscussionNote' : null, body: n.body, system: n.system, created_at: n.createdAt, author: this.userJson(this.users.find((u) => u.id === n.authorId) as ModelUser), resolvable, ...(resolvable ? { resolved: n.resolved ?? false, resolved_by: null } : {}) };
  }

  private userJson(u: ModelUser) {
    return { id: u.id, username: u.username, name: u.name, state: 'active', avatar_url: null, web_url: `${this.base}/${u.username}` };
  }

  private projectJson(p: ModelProject) {
    return { id: p.id, name: p.name, path: p.path.split('/').pop(), path_with_namespace: p.path, default_branch: p.defaultBranch, topics: p.topics, web_url: `${this.base}/${p.path}`, ...(this.omitArchived ? {} : { archived: Boolean(p.archived) }) };
  }

  private mrJson(mr: ModelMr) {
    const project = this.projects.find((p) => p.id === mr.projectId) as ModelProject;
    const user = (id: number) => this.userJson(this.users.find((u) => u.id === id) as ModelUser);
    return {
      id: mr.projectId * 10000 + mr.iid,
      iid: mr.iid,
      project_id: mr.projectId,
      title: mr.title,
      description: mr.description,
      state: mr.state,
      draft: mr.draft,
      work_in_progress: mr.draft,
      author: user(mr.authorId),
      assignees: mr.assigneeIds.map(user),
      reviewers: mr.reviewers.map((r) => user(r.userId)),
      labels: mr.labels,
      source_branch: mr.sourceBranch,
      target_branch: mr.targetBranch ?? project.defaultBranch,
      has_conflicts: mr.hasConflicts,
      head_pipeline: mr.pipeline === null ? null : { id: 1, status: mr.pipeline },
      created_at: mr.createdAt,
      updated_at: mr.updatedAt,
      merged_at: null,
      closed_at: null,
      references: { short: `!${mr.iid}`, relative: `!${mr.iid}`, full: `${project.path}!${mr.iid}` },
      web_url: `${this.base}/${project.path}/-/merge_requests/${mr.iid}`,
    };
  }
}

function ok(body: unknown): ModelAnswer {
  return { status: 200, body };
}
function notFound(): ModelAnswer {
  return { status: 404, body: { message: '404 Not found' } };
}
function forbidden(message: string): ModelAnswer {
  return { status: 403, body: { message } };
}
function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** The model as the extension's transport. */
export function modelHttp(model: GitLabModel) {
  const answer = (a: ModelAnswer) => ({ status: a.status, header: (name: string) => a.headers?.[name.toLowerCase()] ?? null, json: async () => a.body });
  return {
    get: async (path: string) => answer(model.handle({ method: 'GET', path })),
    send: async (method: 'POST' | 'PUT', path: string, body: Record<string, unknown>) => answer(model.handle({ method, path, body })),
  };
}
