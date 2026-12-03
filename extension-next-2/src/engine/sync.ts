// Sync (plan E1.4): reads the member's MRs, the team space and the team's projects from GitLab
// into the cache. An MR is read again only when GitLab's `updated_at` changed. When GitLab cannot
// be reached the cache is kept and the moment is recorded.
import type { Instant } from '../core/clock';
import { isFailure, type GitLabPort, type MrRef, type ReaderFailure } from '../gitlab/port';
import { readSpace } from '../teamspace/space';
import type { ChromeApi } from './chrome';
import { othersThreads } from './comments';
import { mrKey } from './evaluate';
import type { Cache, Host, Settings, Stored } from './model';
import { load, save } from './store';

export type Deps = {
  chrome: ChromeApi;
  now(): Instant;
  gitlab(settings: Settings): GitLabPort;
  /** Starts or stops the pulse of the red icon. Only the service worker has one; it is not state: an alarm restarts it. */
  pulse?(on: boolean): void;
  /** Left out, the host is Chrome. */
  host?: Host;
};

export const isReady = (s: Stored): boolean => Boolean(s.settings.base && s.settings.me && s.settings.mode);

function failed(cache: Cache, failure: ReaderFailure, now: Instant): Cache {
  return { ...cache, failure, unreachableSince: failure.kind === 'gitlab_unavailable' ? (cache.unreachableSince ?? now) : cache.unreachableSince };
}

async function readChanged(gitlab: GitLabPort, cache: Cache, refs: MrRef[], now: Instant): Promise<{ cache: Cache; failure: ReaderFailure | null }> {
  const mrs = { ...cache.mrs };
  const firstSeen = { ...cache.firstSeen };
  let failure: ReaderFailure | null = null;
  for (const ref of refs) {
    const key = mrKey(ref.projectPath, ref.iid);
    firstSeen[key] ??= now;
    if (mrs[key]?.observation.gitlabUpdatedAt === ref.updatedAt) continue;
    const observation = await gitlab.mergeRequest(ref.projectPath, ref.iid);
    if (isFailure(observation)) {
      failure = observation;
      if (observation.kind === 'gitlab_unavailable' || observation.kind === 'not_signed_in') break;
      continue;
    }
    mrs[key] = { observation, readAt: now };
  }
  return { cache: { ...cache, mrs, firstSeen }, failure };
}

const ARCHIVED_FOR_MS = 24 * 3600 * 1000;

/**
 * Whether projects are archived in GitLab (UC-30 E1), from each project's own record: read once a
 * day, and again on Refresh. An archived project is read-only, so its MRs are nobody's move.
 * A record that does not say it is "reader out of date": that project's MRs are left out, not guessed.
 */
async function archivedOf(gitlab: GitLabPort, cache: Cache, paths: string[], now: Instant, force: boolean): Promise<{ archived: Cache['archived']; unknown: Set<string>; failure: ReaderFailure | null }> {
  const archived = { ...cache.archived };
  const unknown = new Set<string>();
  let failure: ReaderFailure | null = null;
  for (const path of new Set(paths)) {
    const known = archived[path];
    if (known && !force && Date.parse(now) - Date.parse(known.readAt) < ARCHIVED_FOR_MS) continue;
    const answer = await gitlab.projectArchived(path);
    if (!isFailure(answer)) {
      archived[path] = { archived: answer, readAt: now };
      continue;
    }
    // GitLab does not show the project's record, or cannot be reached: what was known stays.
    if (answer.kind !== 'reader_out_of_date') continue;
    failure = answer;
    delete archived[path];
    unknown.add(path);
  }
  return { archived, unknown, failure };
}

const isArchived = (archived: Cache['archived'], path: string): boolean => archived[path]?.archived === true;

function prune(cache: Cache): Cache {
  const keep = new Set([...cache.mine, ...cache.team]);
  return {
    ...cache,
    mrs: Object.fromEntries(Object.entries(cache.mrs).filter(([k]) => keep.has(k))),
    firstSeen: Object.fromEntries(Object.entries(cache.firstSeen).filter(([k]) => keep.has(k))),
    threads: Object.fromEntries(Object.entries(cache.threads).filter(([k]) => cache.mine.includes(k))),
  };
}

/**
 * UC-24 A9: the threads of the member's own open MRs, for the Inbox's comments (UC-09 A6). An MR's
 * threads are read again only when its `updated_at` moved since they were last read, so a sync asks
 * nothing of an MR nobody touched. Only the threads others started are kept, as ids, never text.
 */
async function readThreads(gitlab: GitLabPort, cache: Cache, me: string): Promise<{ threads: Cache['threads']; failure: ReaderFailure | null }> {
  const threads = { ...cache.threads };
  let failure: ReaderFailure | null = null;
  for (const key of cache.mine) {
    const observation = cache.mrs[key]?.observation;
    if (!observation || observation.state !== 'opened' || observation.author.username !== me) continue;
    if (threads[key]?.updatedAt === observation.gitlabUpdatedAt) continue;
    const answer = await gitlab.discussions(observation.projectPath, observation.iid);
    if (isFailure(answer)) {
      // What was read before is not counted on: nothing is guessed (rule 19).
      delete threads[key];
      if (answer.kind !== 'not_visible') failure = answer;
      if (answer.kind === 'gitlab_unavailable' || answer.kind === 'not_signed_in') break;
      continue;
    }
    threads[key] = { updatedAt: observation.gitlabUpdatedAt, threads: othersThreads(answer, me) };
  }
  return { threads, failure };
}

/** Reads who is signed in and the member's own MRs (every 2 minutes, and on Refresh). */
export async function syncMine(deps: Deps, options: { force?: boolean } = {}): Promise<void> {
  const stored = await load(deps.chrome);
  const { settings } = stored;
  if (!settings.base || !settings.me) return;
  const now = deps.now();
  const gitlab = deps.gitlab(settings);
  let cache = stored.cache;
  const me = await gitlab.me();
  if (isFailure(me) || me === null) {
    await save(deps.chrome, { cache: failed(cache, me ?? { kind: 'not_signed_in', detail: 'Not signed in to GitLab.' }, now) });
    return;
  }
  if (me.username !== settings.me.username) {
    // UC-28: another person signed in to GitLab in this browser. Nothing of the first is shown to them.
    await save(deps.chrome, { cache: failed(cache, { kind: 'not_signed_in', detail: `GitLab is signed in as ${me.username}, not ${settings.me.username}.` }, now) });
    return;
  }
  const refs = await gitlab.myMergeRequests(me.username);
  if (isFailure(refs)) {
    await save(deps.chrome, { cache: failed(cache, refs, now) });
    return;
  }
  const projects = await archivedOf(gitlab, cache, refs.map((r) => r.projectPath), now, options.force ?? false);
  const open = refs.filter((r) => !isArchived(projects.archived, r.projectPath) && !projects.unknown.has(r.projectPath));
  const read = await readChanged(gitlab, { ...cache, archived: projects.archived }, open, now);
  cache = { ...read.cache, mine: open.map((r) => mrKey(r.projectPath, r.iid)) };
  const comments = read.failure?.kind === 'gitlab_unavailable' || read.failure?.kind === 'not_signed_in' ? { threads: cache.threads, failure: null } : await readThreads(gitlab, cache, me.username);
  const failure = read.failure ?? comments.failure ?? projects.failure;
  cache = prune({ ...cache, threads: comments.threads, watchingSince: cache.watchingSince ?? now, readAt: now, failure, unreachableSince: failure?.kind === 'gitlab_unavailable' ? (cache.unreachableSince ?? now) : null, gitlabVersion: (await gitlab.version()) ?? cache.gitlabVersion });
  await save(deps.chrome, { cache });
}

/** Reads the team space and the open MRs of the team's projects (every 5 and 10 minutes). */
export async function syncTeam(deps: Deps, options: { force?: boolean } = {}): Promise<void> {
  const stored = await load(deps.chrome);
  const { settings } = stored;
  if (!settings.base || !settings.me || settings.mode !== 'team' || !settings.space) return;
  const now = deps.now();
  const gitlab = deps.gitlab(settings);
  let cache = stored.cache;
  const space = await readSpace(gitlab, settings.space, cache.space, now);
  if (isFailure(space)) {
    await save(deps.chrome, { cache: { ...cache, spaceFailure: `${settings.space.name} cannot be read: ${space.detail}` } });
    return;
  }
  cache = { ...cache, space, spaceFailure: space.team.error ? `${settings.space.name}: team.json cannot be read (${space.team.error}).` : null };
  const refs: MrRef[] = [];
  const tracked = (space.team.value?.projects ?? []).map((p) => p.path);
  const projects = await archivedOf(gitlab, cache, tracked, now, options.force ?? false);
  cache = { ...cache, archived: projects.archived };
  let failure: ReaderFailure | null = projects.failure;
  for (const project of space.team.value?.projects ?? []) {
    // UC-21 A2: a tracked project that is archived in GitLab is not read.
    if (isArchived(projects.archived, project.path) || projects.unknown.has(project.path)) continue;
    const list = await gitlab.projectMergeRequests(project.path);
    if (isFailure(list)) {
      if (list.kind !== 'not_visible') failure = list;
      continue;
    }
    refs.push(...list);
  }
  const read = await readChanged(gitlab, cache, refs, now);
  cache = prune({ ...read.cache, team: refs.map((r) => mrKey(r.projectPath, r.iid)), teamReadAt: now, teamWatchingSince: read.cache.teamWatchingSince ?? now });
  if (failure ?? read.failure) cache = { ...cache, failure: failure ?? read.failure };
  await save(deps.chrome, { cache });
}

/** Reads one MR at once: when its page opens (E1.4 AC1), and before a reminder about it (E2.2 AC1). */
export async function readOne(deps: Deps, projectPath: string, iid: number): Promise<boolean> {
  const stored = await load(deps.chrome);
  if (!stored.settings.base || !stored.settings.me) return false;
  const key = mrKey(projectPath, iid);
  const known = stored.cache.mine.includes(key) || stored.cache.team.includes(key);
  // UC-30 E1: an MR of an archived project is not kept, also when its page is opened.
  const gitlab = deps.gitlab(stored.settings);
  const projects = await archivedOf(gitlab, stored.cache, [projectPath], deps.now(), false);
  if (isArchived(projects.archived, projectPath) || projects.unknown.has(projectPath)) {
    const fresh = await load(deps.chrome);
    await save(deps.chrome, { cache: { ...fresh.cache, archived: { ...fresh.cache.archived, ...projects.archived }, mine: fresh.cache.mine.filter((k) => k !== key), team: fresh.cache.team.filter((k) => k !== key) } });
    return false;
  }
  const observation = await gitlab.mergeRequest(projectPath, iid);
  if (isFailure(observation)) return false;
  const me = stored.settings.me.username;
  const involved = observation.author.username === me || observation.reviewers.some((r) => r.user.username === me);
  if (!known && !involved) return false;
  const now = deps.now();
  const fresh = await load(deps.chrome);
  const cache = { ...fresh.cache, archived: { ...fresh.cache.archived, ...projects.archived }, mrs: { ...fresh.cache.mrs, [key]: { observation, readAt: now } }, firstSeen: { ...fresh.cache.firstSeen, [key]: fresh.cache.firstSeen[key] ?? now } };
  if (!known && observation.state === 'opened') cache.mine = [...cache.mine, key];
  await save(deps.chrome, { cache });
  return true;
}
