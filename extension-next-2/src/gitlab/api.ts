// The GitLab port over a transport (plan E1.3). Reads are GET under /api/v4; the MR itself is read
// by the REST reader of today's extension. Every request passes the guard first.
import type { MrObservation } from '../core/timeline';
import { isFailure, type ReaderFailure } from './gitlab_reader';
import { allowedRead, allowedWrite } from './guard';
import { encodeProject, type CommentThread, type GitLabHttp, type GitLabPort, type GitLabUser, type HttpAnswer, type MrRef, type ProjectMember, type Result, type SpaceRef, type WriteFailure } from './port';
import { createRestReader } from './rest_reader';

export const SPACE_TOPIC = 'balto-team';
const PER_PAGE = 100;
const MAX_PAGES = 20;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

class Failed extends Error {
  constructor(readonly failure: ReaderFailure) {
    super(failure.detail);
  }
}
const outOfDate = (what: string) => new Failed({ kind: 'reader_out_of_date', detail: `Cannot find ${what}.` });

function failureOfStatus(status: number): ReaderFailure | null {
  if (status === 401) return { kind: 'not_signed_in', detail: 'Not signed in to GitLab.' };
  if (status === 403 || status === 404) return { kind: 'not_visible', detail: 'GitLab does not show this to the member.' };
  if (status === 429 || status >= 500) return { kind: 'gitlab_unavailable', detail: `GitLab answered ${status}.` };
  return null;
}

async function messageOf(answer: HttpAnswer): Promise<string> {
  try {
    const body = await answer.json();
    if (isObject(body)) {
      const message = body.message ?? body.error;
      if (typeof message === 'string') return message;
      if (isObject(message)) return Object.entries(message).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join(', ') : String(v)}`).join('; ');
    }
  } catch {
    // no JSON: the status says it
  }
  return `GitLab answered ${answer.status}.`;
}

/** Base64 of UTF-8 text, without Buffer, for the service worker. */
export function decodeBase64(text: string): string {
  const binary = atob(text.replace(/\s/g, ''));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

const userOf = (raw: unknown): GitLabUser | null => {
  if (!isObject(raw)) return null;
  const id = num(raw.id);
  const username = str(raw.username);
  const name = str(raw.name);
  if (id === null || username === null || name === null) return null;
  return { id, username, name, avatarUrl: str(raw.avatar_url) };
};

const spaceOf = (raw: unknown): SpaceRef | null => {
  if (!isObject(raw)) return null;
  const id = num(raw.id);
  const path = str(raw.path_with_namespace);
  const name = str(raw.name);
  if (id === null || path === null || name === null) return null;
  return { id, path, name, defaultBranch: str(raw.default_branch) ?? 'main' };
};

/**
 * UC-24 A9: from GitLab's discussions of an MR, the threads that can be resolved and that a person
 * started: the id, who started it, whether every note that can be resolved is. A system note and a
 * plain comment cannot be resolved and are left out. The text of a note is never read (rule 2).
 */
function threadsOf(list: unknown[]): CommentThread[] {
  return list.flatMap((raw): CommentThread[] => {
    const id = isObject(raw) ? str(raw.id) : null;
    const notes = isObject(raw) && Array.isArray(raw.notes) ? raw.notes : null;
    if (id === null || notes === null || notes.length === 0) throw outOfDate('a discussion\'s id or its notes');
    const first: unknown = notes[0];
    if (!isObject(first) || typeof first.system !== 'boolean') throw outOfDate('whether a note is the system\'s');
    if (first.system) return [];
    const resolvable = notes.filter((note) => {
      if (!isObject(note) || typeof note.resolvable !== 'boolean') throw outOfDate('whether a note can be resolved');
      return note.resolvable;
    }) as Json[];
    if (resolvable.length === 0) return [];
    const startedBy = isObject(first.author) ? str(first.author.username) : null;
    if (startedBy === null) throw outOfDate('who started a thread');
    const states = resolvable.map((note) => {
      if (typeof note.resolved !== 'boolean') throw outOfDate('whether a thread is resolved');
      return note.resolved;
    });
    return [{ id, startedBy, resolved: states.every(Boolean) }];
  });
}

export function createGitLab(options: { base: string; http: GitLabHttp; jiraBase?: string | null }): GitLabPort {
  const { base, http } = options;

  const guardedGet = async (path: string): Promise<HttpAnswer> => {
    const verdict = allowedRead(path);
    if (!verdict.ok) throw new Error(verdict.reason);
    return http.get(path);
  };

  const reader = createRestReader({ base, jiraBase: options.jiraBase ?? null, get: guardedGet });

  async function getJson(path: string): Promise<{ body: unknown; next: string | null } | null> {
    let answer: HttpAnswer;
    try {
      answer = await guardedGet(path);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Balto')) throw error;
      throw new Failed({ kind: 'gitlab_unavailable', detail: 'GitLab could not be reached.' });
    }
    const failure = failureOfStatus(answer.status);
    if (failure) throw new Failed(failure);
    if (answer.status !== 200) throw outOfDate(`${path.split('?')[0]} (answered ${answer.status})`);
    try {
      return { body: await answer.json(), next: answer.header('x-next-page') || null };
    } catch {
      throw outOfDate(`JSON from ${path.split('?')[0]}`);
    }
  }

  async function getAll(path: string): Promise<unknown[]> {
    const items: unknown[] = [];
    let page: string | null = '1';
    for (let i = 0; page && i < MAX_PAGES; i += 1) {
      const sep = path.includes('?') ? '&' : '?';
      const answer = await getJson(`${path}${sep}per_page=${PER_PAGE}&page=${page}`);
      if (!answer || !Array.isArray(answer.body)) throw outOfDate(`a list from ${path.split('?')[0]}`);
      items.push(...answer.body);
      page = answer.next ?? (answer.body.length === PER_PAGE ? String(Number(page) + 1) : null);
    }
    return items;
  }

  async function attempt<T>(work: () => Promise<T>): Promise<Result<T>> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof Failed) return error.failure;
      throw error;
    }
  }

  const refsOf = (list: unknown[]): MrRef[] =>
    list.map((raw) => {
      if (!isObject(raw)) throw outOfDate('an MR in a list');
      const iid = num(raw.iid);
      const updatedAt = str(raw.updated_at);
      const full = isObject(raw.references) ? str(raw.references.full) : null;
      const projectPath = full ? full.replace(/![0-9]+$/, '') : null;
      if (iid === null || updatedAt === null || !projectPath) throw outOfDate('an MR\'s project, iid or last update');
      return { projectPath, iid, updatedAt };
    });

  async function send(method: 'POST' | 'PUT', path: string, body: Record<string, unknown>): Promise<{ answer: HttpAnswer } | WriteFailure> {
    const verdict = allowedWrite(method, path, body);
    if (!verdict.ok) return { kind: 'not_allowed', detail: verdict.reason };
    let answer: HttpAnswer;
    try {
      answer = await http.send(method, path, body);
    } catch (error) {
      if (isObject(error) && error.kind === 'needs_gitlab_tab') return { kind: 'needs_gitlab_tab', detail: 'Open GitLab to do this.' };
      return { kind: 'gitlab_unavailable', detail: 'GitLab could not be reached.' };
    }
    if (answer.status === 401) return { kind: 'not_signed_in', detail: 'Not signed in to GitLab.' };
    if (answer.status >= 500 || answer.status === 429) return { kind: 'gitlab_unavailable', detail: `GitLab answered ${answer.status}.` };
    if (answer.status === 400 && /last_commit_id|been updated|has changed/i.test(await messageOf(answer))) return { kind: 'conflict', detail: 'Someone saved this file meanwhile.' };
    if (answer.status >= 400) return { kind: 'refused', detail: await messageOf(answer) };
    return { answer };
  }

  return {
    base,
    version: () => reader.gitlabVersion(),

    me: () =>
      attempt(async () => {
        try {
          const answer = await getJson('/api/v4/user');
          const user = userOf(answer?.body);
          if (!user) throw outOfDate('the signed-in user');
          return user;
        } catch (error) {
          if (error instanceof Failed && error.failure.kind === 'not_signed_in') return null;
          throw error;
        }
      }),

    myMergeRequests: (username) =>
      attempt(async () => {
        const user = encodeURIComponent(username);
        const [asReviewer, asAuthor] = await Promise.all([
          // GitLab lists the MRs of archived projects too, unless asked not to (UC-30 E1).
          getAll(`/api/v4/merge_requests?scope=all&state=opened&non_archived=true&reviewer_username=${user}`),
          getAll(`/api/v4/merge_requests?scope=all&state=opened&non_archived=true&author_username=${user}`),
        ]);
        const seen = new Map<string, MrRef>();
        for (const ref of [...refsOf(asReviewer), ...refsOf(asAuthor)]) seen.set(`${ref.projectPath}!${ref.iid}`, ref);
        return [...seen.values()];
      }),

    projectMergeRequests: (projectPath) => attempt(async () => refsOf(await getAll(`/api/v4/projects/${encodeProject(projectPath)}/merge_requests?state=opened&order_by=updated_at`))),

    async mergeRequest(projectPath, iid): Promise<Result<MrObservation>> {
      return reader.readMergeRequest(projectPath, iid, 'background');
    },

    discussions: (projectPath, iid) => attempt(async () => threadsOf(await getAll(`/api/v4/projects/${encodeProject(projectPath)}/merge_requests/${iid}/discussions`))),

    projectArchived: (projectPath) =>
      attempt(async () => {
        const answer = await getJson(`/api/v4/projects/${encodeProject(projectPath)}`);
        const archived = isObject(answer?.body) ? answer.body.archived : undefined;
        // Rule 19: a record that does not say it is never guessed.
        if (typeof archived !== 'boolean') throw outOfDate('whether the project is archived');
        return archived;
      }),

    userId: (username) =>
      attempt(async () => {
        const answer = await getJson(`/api/v4/users?username=${encodeURIComponent(username)}`);
        const first = Array.isArray(answer?.body) ? userOf(answer.body[0]) : null;
        if (!first) throw new Failed({ kind: 'not_visible', detail: `GitLab shows no user ${username}.` });
        return first.id;
      }),

    spaces: () =>
      attempt(async () => {
        const list = await getAll(`/api/v4/projects?topic=${SPACE_TOPIC}&membership=true&simple=true&archived=false`);
        return list.map(spaceOf).filter((s): s is SpaceRef => s !== null);
      }),

    space: (path) =>
      attempt(async () => {
        const answer = await getJson(`/api/v4/projects/${encodeProject(path)}`);
        const space = spaceOf(answer?.body);
        if (!space) throw outOfDate('the team space project');
        return space;
      }),

    projectMembers: (projectPath) =>
      attempt(async () => {
        const list = await getAll(`/api/v4/projects/${encodeProject(projectPath)}/members/all`);
        return list.flatMap((raw): ProjectMember[] => {
          const user = userOf(raw);
          const level = isObject(raw) ? num(raw.access_level) : null;
          const state = isObject(raw) ? str(raw.state) : null;
          if (!user || level === null || (state !== null && state !== 'active') || (isObject(raw) && raw.bot === true)) return [];
          return [{ ...user, accessLevel: level }];
        });
      }),

    file: (projectPath, path, ref) =>
      attempt(async () => {
        try {
          const answer = await getJson(`/api/v4/projects/${encodeProject(projectPath)}/repository/files/${encodeURIComponent(path)}?ref=${encodeURIComponent(ref)}`);
          const body = answer?.body;
          if (!isObject(body)) throw outOfDate(`the file ${path}`);
          const content = str(body.content);
          const blobId = str(body.blob_id);
          const lastCommitId = str(body.last_commit_id);
          if (content === null || blobId === null || lastCommitId === null) throw outOfDate(`the file ${path}`);
          return { content: body.encoding === 'base64' ? decodeBase64(content) : content, blobId, lastCommitId };
        } catch (error) {
          if (error instanceof Failed && error.failure.kind === 'not_visible') return null;
          throw error;
        }
      }),

    tree: (projectPath, path, ref) =>
      attempt(async () => {
        try {
          const list = await getAll(`/api/v4/projects/${encodeProject(projectPath)}/repository/tree?path=${encodeURIComponent(path)}&ref=${encodeURIComponent(ref)}`);
          return list.flatMap((raw) => (isObject(raw) && raw.type === 'blob' && str(raw.path) && str(raw.id) ? [{ path: raw.path as string, blobId: raw.id as string }] : []));
        } catch (error) {
          if (error instanceof Failed && error.failure.kind === 'not_visible') return null;
          throw error;
        }
      }),

    fileCommits: (projectPath, path, ref) =>
      attempt(async () => {
        const answer = await getJson(`/api/v4/projects/${encodeProject(projectPath)}/repository/commits?ref_name=${encodeURIComponent(ref)}&path=${encodeURIComponent(path)}&per_page=20`);
        if (!Array.isArray(answer?.body)) throw outOfDate(`the history of ${path}`);
        return answer.body.flatMap((raw) => {
          const id = isObject(raw) ? str(raw.id) : null;
          const at = isObject(raw) ? (str(raw.committed_date) ?? str(raw.created_at)) : null;
          return id && at ? [{ id, at }] : [];
        });
      }),

    groups: () =>
      attempt(async () => {
        const list = await getAll('/api/v4/groups?min_access_level=40&all_available=false');
        return list.flatMap((raw) => (isObject(raw) && num(raw.id) !== null && str(raw.full_path) ? [{ id: raw.id as number, fullPath: raw.full_path as string, name: str(raw.name) ?? (raw.full_path as string) }] : []));
      }),

    groupProjects: (groupId) =>
      attempt(async () => {
        const list = await getAll(`/api/v4/groups/${groupId}/projects?include_subgroups=true&archived=false&simple=true`);
        return list.flatMap((raw) => {
          const space = spaceOf(raw);
          return space && !(isObject(raw) && Array.isArray(raw.topics) && raw.topics.includes(SPACE_TOPIC)) ? [{ id: space.id, path: space.path, name: space.name }] : [];
        });
      }),

    async setReviewers(projectPath, iid, userIds) {
      const result = await send('PUT', `/api/v4/projects/${encodeProject(projectPath)}/merge_requests/${iid}`, { reviewer_ids: userIds });
      return 'answer' in result ? null : result;
    },

    async commitFile(projectPath, branch, path, content, lastCommitId, message) {
      const body: Record<string, unknown> = { branch, content, commit_message: message };
      if (lastCommitId !== null) body.last_commit_id = lastCommitId;
      const result = await send(lastCommitId === null ? 'POST' : 'PUT', `/api/v4/projects/${encodeProject(projectPath)}/repository/files/${encodeURIComponent(path)}`, body);
      return 'answer' in result ? null : result;
    },

    async createProject(namespaceId, name, path) {
      const result = await send('POST', '/api/v4/projects', { name, path, namespace_id: namespaceId, topics: [SPACE_TOPIC], visibility: 'private', initialize_with_readme: true });
      if (!('answer' in result)) return result;
      const space = spaceOf(await result.answer.json());
      return space ?? { kind: 'reader_out_of_date', detail: 'Cannot find the project GitLab created.' };
    },

    async createBranch(projectPath, branch, ref) {
      const result = await send('POST', `/api/v4/projects/${encodeProject(projectPath)}/repository/branches`, { branch, ref });
      return 'answer' in result ? null : result;
    },
  };
}

export { isFailure };
