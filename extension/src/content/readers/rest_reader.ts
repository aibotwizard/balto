// Reads MRs from GitLab's own REST interface (/api/v4) with the member's signed-in session
// (decision D28). Only GET requests. From the description it keeps only the Jira keys and the
// evidence flag; from notes only their kind, author and time (constitution article 12).
// When a field it needs is missing it reports "reader out of date" and never guesses.
import type { MrObservation } from '../../background/guard/guard.js';
import type { GitLabReader, GitLabUserRef, MergedPortion, OverviewResult, ReaderFailure, Trigger } from './gitlab_reader.js';
import { hasEvidenceBlock, jiraKeysOf, jiraUrlOf } from './jira_keys.js';

export const REST_READER_VERSION = 'rest-1';

/** A GET with the session. `path` starts with /api/v4. */
export type GitLabGet = (path: string) => Promise<{ status: number; header(name: string): string | null; json(): Promise<unknown> }>;

type Json = Record<string, unknown>;
type Activity = MrObservation['activity'][number];

class OutOfDate extends Error {}
class Failed extends Error {
  constructor(readonly failure: ReaderFailure) {
    super(failure.detail);
  }
}

const PER_PAGE = 100;
const MAX_PAGES = 50;
export const HISTORY_PORTION = 20; // MRs per portion of the history import

const PIPELINE: Readonly<Record<string, MrObservation['pipeline']>> = {
  success: 'success',
  failed: 'failed',
  canceled: 'failed',
  created: 'running',
  waiting_for_resource: 'running',
  preparing: 'running',
  pending: 'running',
  running: 'running',
  scheduled: 'running',
  skipped: 'none',
  manual: 'none',
};

const REVIEW_STATE: Readonly<Record<string, MrObservation['reviewers'][number]['state']>> = {
  unreviewed: 'unreviewed',
  unapproved: 'unreviewed',
  review_started: 'review_started',
  reviewed: 'reviewed',
  requested_changes: 'requested_changes',
  approved: 'approved',
};

/** GitLab's system notes, by their wording in the latest release. Unknown notes are left out, never guessed. */
const SYSTEM_NOTES: readonly [RegExp, Activity['kind']][] = [
  [/^marked this merge request as \*\*ready\*\*/i, 'marked_ready'],
  [/^marked this merge request as \*\*draft\*\*/i, 'marked_draft'],
  [/^(re)?requested (a )?review from /i, 'review_requested'],
  [/^approved this merge request/i, 'approved'],
  [/^(unapproved this merge request|revoked approval)/i, 'approval_removed'],
  [/^requested changes/i, 'changes_requested'],
  [/^(left review comments|reviewed)\b/i, 'review_submitted'],
  [/^added \d+ (new )?commits?/i, 'pushed'],
  [/^reopened\b/i, 'reopened'],
];

function need<T>(value: unknown, check: (v: unknown) => v is T, what: string): T {
  if (!check(value)) throw new OutOfDate(what);
  return value;
}
const isString = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean';
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isArray = (v: unknown): v is unknown[] => Array.isArray(v);
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

export function createRestReader(options: { get: GitLabGet; base: string; jiraBase: string | null }): GitLabReader {
  const { get, base } = options;
  const bots = new Map<number, boolean>();
  let version: string | null | undefined;

  async function fetchJson(path: string): Promise<{ body: unknown; next: string | null; total: string | null }> {
    let response: Awaited<ReturnType<GitLabGet>>;
    try {
      response = await get(path);
    } catch {
      throw new Failed({ kind: 'gitlab_unavailable', detail: 'GitLab could not be reached.' });
    }
    if (response.status === 401) throw new Failed({ kind: 'not_signed_in', detail: 'Not signed in to GitLab.' });
    if (response.status === 403 || response.status === 404) throw new Failed({ kind: 'not_visible', detail: 'GitLab does not show this to the member.' });
    if (response.status >= 500 || response.status === 429) throw new Failed({ kind: 'gitlab_unavailable', detail: `GitLab answered ${response.status}.` });
    if (response.status !== 200) throw new OutOfDate(`${path.split('?')[0]} answered ${response.status}`);
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new OutOfDate(`${path.split('?')[0]} did not answer JSON`);
    }
    return { body, next: response.header('x-next-page') || null, total: response.header('x-total') || null };
  }

  async function fetchAll(path: string): Promise<unknown[]> {
    const items: unknown[] = [];
    let page: string | null = '1';
    for (let i = 0; page && i < MAX_PAGES; i += 1) {
      const sep = path.includes('?') ? '&' : '?';
      const { body, next } = await fetchJson(`${path}${sep}per_page=${PER_PAGE}&page=${page}`);
      const list = need(body, isArray, `${path.split('?')[0]} is not a list`);
      items.push(...list);
      page = next ?? (list.length === PER_PAGE ? String(Number(page) + 1) : null);
    }
    return items;
  }

  /** Whether a user is a bot, from GitLab's own user record. Cached for the reader's life. */
  async function isBot(id: number): Promise<boolean> {
    const known = bots.get(id);
    if (known !== undefined) return known;
    const { body } = await fetchJson(`/api/v4/users/${id}`);
    const bot = need(need(body, isObject, 'user').bot, isBoolean, 'the user\'s bot flag');
    bots.set(id, bot);
    return bot;
  }

  async function userRef(value: unknown): Promise<GitLabUserRef> {
    const user = need(value, isObject, 'a user');
    return {
      username: need(user.username, isString, 'a username'),
      name: need(user.name, isString, 'a user\'s name'),
      isBot: await isBot(need(user.id, isNumber, 'a user id')),
    };
  }

  const project = (path: string) => `/api/v4/projects/${encodeURIComponent(path)}`;

  async function gitlabVersion(): Promise<string | null> {
    if (version !== undefined) return version;
    try {
      const { body } = await fetchJson('/api/v4/version');
      version = isObject(body) && isString(body.version) ? body.version : null;
    } catch {
      version = null;
    }
    return version;
  }

  async function activityOf(notes: unknown[], mr: Json): Promise<Activity[]> {
    const out: Activity[] = [];
    for (const raw of notes) {
      const note = need(raw, isObject, 'a note');
      const at = need(note.created_at, isTime, 'a note\'s time');
      const system = need(note.system, isBoolean, 'whether a note is the system\'s');
      let kind: Activity['kind'] | null = 'commented';
      if (system) {
        const body = need(note.body, isString, 'a system note');
        kind = SYSTEM_NOTES.find(([pattern]) => pattern.test(body))?.[1] ?? null;
      }
      if (kind) out.push({ kind, actor: await userRef(note.author), at });
    }
    // Merged and closed carry their own time and person on the MR itself.
    if (isTime(mr.merged_at) && isObject(mr.merge_user ?? mr.merged_by)) out.push({ kind: 'merged', actor: await userRef(mr.merge_user ?? mr.merged_by), at: mr.merged_at });
    if (isTime(mr.closed_at) && isObject(mr.closed_by)) out.push({ kind: 'closed', actor: await userRef(mr.closed_by), at: mr.closed_at });
    return out;
  }

  async function read(projectPath: string, iid: number, trigger: Trigger): Promise<MrObservation> {
    const path = `${project(projectPath)}/merge_requests/${iid}`;
    const [mrBody, reviewersBody, approvalsBody, notes] = await Promise.all([
      fetchJson(path),
      fetchJson(`${path}/reviewers`),
      fetchJson(`${path}/approvals`),
      fetchAll(`${path}/notes?sort=asc&order_by=created_at`),
    ]);
    const mr = need(mrBody.body, isObject, 'the merge request');
    const state = need(mr.state, isString, 'the MR\'s state');
    const draft = isBoolean(mr.draft) ? mr.draft : need(mr.work_in_progress, isBoolean, 'whether the MR is a draft');
    const pipelineStatus = mr.head_pipeline === null || mr.head_pipeline === undefined ? null : need(need(mr.head_pipeline, isObject, 'the pipeline').status, isString, 'the pipeline\'s status');
    const pipeline = pipelineStatus === null ? 'none' : PIPELINE[pipelineStatus];
    if (!pipeline) throw new OutOfDate(`the pipeline status "${pipelineStatus}"`);
    const title = need(mr.title, isString, 'the title');
    const sourceBranch = need(mr.source_branch, isString, 'the source branch');
    const description = mr.description === null ? null : need(mr.description, isString, 'the description');
    const jiraKeys = jiraKeysOf({ title, sourceBranch, description });

    const reviewers = [];
    for (const raw of need(reviewersBody.body, isArray, 'the reviewers')) {
      const entry = need(raw, isObject, 'a reviewer');
      const reviewState = REVIEW_STATE[need(entry.state, isString, 'a review state')];
      if (!reviewState) throw new OutOfDate(`the review state "${String(entry.state)}"`);
      reviewers.push({ user: await userRef(entry.user), state: reviewState });
    }

    const approvals = need(approvalsBody.body, isObject, 'the approvals');
    const approvedBy: GitLabUserRef[] = [];
    const activity = await activityOf(notes, mr);
    for (const raw of need(approvals.approved_by, isArray, 'who approved')) {
      const entry = need(raw, isObject, 'an approval');
      const user = await userRef(entry.user);
      approvedBy.push(user);
      // The approval's own time, when no system note gave it.
      if (isTime(entry.approved_at) && !activity.some((a) => a.kind === 'approved' && a.actor.username === user.username)) {
        activity.push({ kind: 'approved', actor: user, at: entry.approved_at });
      }
    }
    activity.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

    const assignees = [];
    for (const user of isArray(mr.assignees) ? mr.assignees : []) assignees.push(await userRef(user));
    const labels = need(mr.labels, isArray, 'the labels').map((l) => need(l, isString, 'a label'));

    return {
      gitlabUrl: base,
      projectPath,
      iid: need(mr.iid, isNumber, 'the iid'),
      webUrl: need(mr.web_url, isString, 'the link'),
      title,
      state: state === 'merged' ? 'merged' : state === 'closed' ? 'closed' : state === 'opened' || state === 'locked' ? 'opened' : (() => { throw new OutOfDate(`the MR state "${state}"`); })(),
      draft,
      author: await userRef(mr.author),
      assignees,
      reviewers,
      approvedBy,
      approvalsStillRequired: isNumber(approvals.approvals_left) ? approvals.approvals_left : null,
      pipeline,
      hasConflicts: need(mr.has_conflicts, isBoolean, 'whether the MR has conflicts'),
      labels,
      sourceBranch,
      targetBranch: need(mr.target_branch, isString, 'the target branch'),
      changedLines: null,
      changedPaths: null,
      jiraKeys,
      jiraUrl: jiraUrlOf(jiraKeys, options.jiraBase),
      aiFindings: null,
      hasEvidenceBlock: hasEvidenceBlock(description),
      activity,
      gitlabUpdatedAt: need(mr.updated_at, isTime, 'the time of the last update'),
      trigger,
      readerVersion: REST_READER_VERSION,
      gitlabVersion: await gitlabVersion(),
    };
  }

  const failureOf = (error: unknown): ReaderFailure => {
    if (error instanceof Failed) return error.failure;
    if (error instanceof OutOfDate) return { kind: 'reader_out_of_date', detail: `Cannot find ${error.message}.` };
    throw error;
  };

  return {
    version: REST_READER_VERSION,
    gitlabVersion,

    async currentUser() {
      try {
        const { body } = await fetchJson('/api/v4/user');
        return await userRef(body);
      } catch (error) {
        if (error instanceof Failed && error.failure.kind === 'not_signed_in') return null;
        throw error;
      }
    },

    async readMergeRequest(projectPath, iid, trigger) {
      try {
        return await read(projectPath, iid, trigger);
      } catch (error) {
        return failureOf(error);
      }
    },

    async listMerged(projectPath, since, page): Promise<MergedPortion | ReaderFailure> {
      try {
        // Ordered by creation, so that MRs merged during the import do not shift the pages already read.
        const query = `state=merged&updated_after=${encodeURIComponent(since)}&order_by=created_at&sort=asc&per_page=${HISTORY_PORTION}&page=${page}`;
        const { body, next, total } = await fetchJson(`${project(projectPath)}/merge_requests?${query}`);
        const iids: number[] = [];
        for (const raw of need(body, isArray, 'the list of merged MRs')) {
          const entry = need(raw, isObject, 'a merged MR');
          const iid = need(entry.iid, isNumber, 'an MR\'s iid');
          // GitLab lists MRs updated since then, some merged long before; and an MR imported from
          // elsewhere may have no merge time at all. Neither is guessed into the 90 days.
          if (entry.merged_at === null) continue;
          if (Date.parse(need(entry.merged_at, isTime, 'when an MR was merged')) >= Date.parse(since)) iids.push(iid);
        }
        const count = total === null ? null : Number(total);
        return { iids, total: count !== null && Number.isInteger(count) && count >= 0 ? count : null, nextPage: next ? Number(next) : null };
      } catch (error) {
        return failureOf(error);
      }
    },

    async readOverview(projectPath, opts = {}): Promise<OverviewResult | ReaderFailure> {
      let listed: unknown[];
      try {
        listed = await fetchAll(`${project(projectPath)}/merge_requests?state=opened&order_by=updated_at`);
      } catch (error) {
        return failureOf(error);
      }
      const result: OverviewResult = { observations: [], complete: true, failures: [] };
      let done = 0;
      for (const raw of listed) {
        const entry = isObject(raw) ? raw : {};
        const iid = isNumber(entry.iid) ? entry.iid : null;
        const updatedAt = isTime(entry.updated_at) ? entry.updated_at : null;
        if (iid === null || updatedAt === null) {
          result.complete = false;
          result.failures.push({ iid, failure: { kind: 'reader_out_of_date', detail: 'Cannot find an MR\'s iid or last update in the list.' } });
          continue;
        }
        const reused = opts.reuse?.(iid, updatedAt);
        try {
          result.observations.push(reused ? { ...reused, trigger: opts.trigger ?? 'overview' } : await read(projectPath, iid, opts.trigger ?? 'overview'));
        } catch (error) {
          result.complete = false;
          result.failures.push({ iid, failure: failureOf(error) });
        }
        done += 1;
        opts.onProgress?.(done, listed.length);
      }
      return result;
    },
  };
}
