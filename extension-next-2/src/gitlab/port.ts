// The GitLab port (plan E1.3). Everything extension-next knows about GitLab's REST interface is in
// src/gitlab/. The rest of the extension sees these types and nothing of GitLab's answers.
import type { MrObservation } from '../core/timeline';
import type { ReaderFailure } from './gitlab_reader';

export type { ReaderFailure };
export { isFailure } from './gitlab_reader';

/** One answer of GitLab, as the transport gives it. */
export type HttpAnswer = { status: number; header(name: string): string | null; json(): Promise<unknown> };

/**
 * How requests reach GitLab. `get` runs from the service worker. `send` is the only way to change
 * GitLab, and every call passes `allowedWrite` first (constitution rule 1, plan E3.4).
 */
export type GitLabHttp = {
  get(path: string): Promise<HttpAnswer>;
  send(method: 'POST' | 'PUT', path: string, body: Record<string, unknown>): Promise<HttpAnswer>;
};

export type GitLabUser = { id: number; username: string; name: string; avatarUrl: string | null };

/** An open MR as GitLab's lists show it: enough to decide whether to read it again. */
export type MrRef = { projectPath: string; iid: number; updatedAt: string };

/**
 * UC-24 A9: a thread of an MR that GitLab lets be resolved: its id, who started it, and whether it is
 * resolved. Never its text, nor the line it is on (rule 2).
 */
export type CommentThread = { id: string; startedBy: string; resolved: boolean };

/** A project tagged with the topic `balto-team` that the member belongs to (UC-28 step 4). */
export type SpaceRef = { id: number; path: string; name: string; defaultBranch: string };

export type ProjectMember = GitLabUser & { accessLevel: number };

export type RepositoryFile = { content: string; blobId: string; lastCommitId: string };

export type TreeEntry = { path: string; blobId: string };

/** A commit that changed a file: only its id and when, never its diff. */
export type FileCommit = { id: string; at: string };

export type GroupRef = { id: number; fullPath: string; name: string };

export type ProjectRef = { id: number; path: string; name: string };

/** A write GitLab refused, in GitLab's own words when it gave any (UX section 5, "refused"). */
export type WriteFailure = {
  kind: 'refused' | 'conflict' | 'needs_gitlab_tab' | 'not_signed_in' | 'gitlab_unavailable' | 'not_allowed';
  detail: string;
};

export type Result<T> = T | ReaderFailure;

/** GitLab's access levels. Maintainer and Owner are admins of a team space (specification, section 3). */
export const ACCESS = { guest: 10, reporter: 20, developer: 30, maintainer: 40, owner: 50 } as const;

export interface GitLabPort {
  readonly base: string;
  me(): Promise<Result<GitLabUser | null>>;
  version(): Promise<string | null>;
  /** Open MRs where the user is a reviewer or the author, in every project they can see. */
  myMergeRequests(username: string): Promise<Result<MrRef[]>>;
  /** Open MRs of one project. */
  projectMergeRequests(projectPath: string): Promise<Result<MrRef[]>>;
  mergeRequest(projectPath: string, iid: number): Promise<Result<MrObservation>>;
  /** UC-24 A9: the threads of an MR that can be resolved and that a person started, oldest first. */
  discussions(projectPath: string, iid: number): Promise<Result<CommentThread[]>>;
  /** Whether the project is archived in GitLab, from the project's own record. Its MRs can be neither merged nor closed. */
  projectArchived(projectPath: string): Promise<Result<boolean>>;
  userId(username: string): Promise<Result<number>>;
  spaces(): Promise<Result<SpaceRef[]>>;
  space(path: string): Promise<Result<SpaceRef>>;
  projectMembers(projectPath: string): Promise<Result<ProjectMember[]>>;
  file(projectPath: string, path: string, ref: string): Promise<Result<RepositoryFile | null>>;
  tree(projectPath: string, path: string, ref: string): Promise<Result<TreeEntry[] | null>>;
  /** The latest commits that changed one file of the team space, newest first: the agreement's history. */
  fileCommits(projectPath: string, path: string, ref: string): Promise<Result<FileCommit[]>>;
  /** Groups where the user may create a project: Maintainer or more. */
  groups(): Promise<Result<GroupRef[]>>;
  groupProjects(groupId: number): Promise<Result<ProjectRef[]>>;

  /** Sets the reviewers of an MR. The only change to an MR Balto ever makes. */
  setReviewers(projectPath: string, iid: number, userIds: number[]): Promise<WriteFailure | null>;
  /** Creates or changes one file of the team space. `lastCommitId` null creates it. */
  commitFile(projectPath: string, branch: string, path: string, content: string, lastCommitId: string | null, message: string): Promise<WriteFailure | null>;
  createProject(namespaceId: number, name: string, path: string): Promise<Result<SpaceRef> | WriteFailure>;
  createBranch(projectPath: string, branch: string, ref: string): Promise<WriteFailure | null>;
}

/** Any failure of a write, including a read failure on the way. */
export function isWriteFailure(value: unknown): value is WriteFailure {
  return typeof value === 'object' && value !== null && ['refused', 'conflict', 'needs_gitlab_tab', 'not_allowed', 'not_signed_in', 'gitlab_unavailable', 'not_visible', 'reader_out_of_date'].includes((value as { kind?: string }).kind ?? '');
}

export const encodeProject = (path: string): string => encodeURIComponent(path);
