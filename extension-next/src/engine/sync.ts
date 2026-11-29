// Sync (plan E1.4): reads the member's MRs, the team space and the team's projects from GitLab
// into the cache. An MR is read again only when GitLab's `updated_at` changed. When GitLab cannot
// be reached the cache is kept and the moment is recorded.
import type { Instant } from '../core/clock';
import { isFailure, type GitLabPort, type MrRef, type ReaderFailure } from '../gitlab/port';
import { readSpace } from '../teamspace/space';
import type { ChromeApi } from './chrome';
import { mrKey } from './evaluate';
import type { Cache, Settings, Stored } from './model';
import { load, save } from './store';

export type Deps = {
  chrome: ChromeApi;
  now(): Instant;
  gitlab(settings: Settings): GitLabPort;
  /** Starts or stops the pulse of the red icon. Only the service worker has one; it is not state: an alarm restarts it. */
  pulse?(on: boolean): void;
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

function prune(cache: Cache): Cache {
  const keep = new Set([...cache.mine, ...cache.team]);
  return {
    ...cache,
    mrs: Object.fromEntries(Object.entries(cache.mrs).filter(([k]) => keep.has(k))),
    firstSeen: Object.fromEntries(Object.entries(cache.firstSeen).filter(([k]) => keep.has(k))),
  };
}

/** Reads who is signed in and the member's own MRs (every 2 minutes, and on Refresh). */
export async function syncMine(deps: Deps): Promise<void> {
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
  const read = await readChanged(gitlab, cache, refs, now);
  cache = { ...read.cache, mine: refs.map((r) => mrKey(r.projectPath, r.iid)) };
  cache = prune({ ...cache, watchingSince: cache.watchingSince ?? now, readAt: now, failure: read.failure, unreachableSince: read.failure?.kind === 'gitlab_unavailable' ? (cache.unreachableSince ?? now) : null, gitlabVersion: (await gitlab.version()) ?? cache.gitlabVersion });
  await save(deps.chrome, { cache });
}

/** Reads the team space and the open MRs of the team's projects (every 5 and 10 minutes). */
export async function syncTeam(deps: Deps): Promise<void> {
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
  let failure: ReaderFailure | null = null;
  for (const project of space.team.value?.projects ?? []) {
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
  const observation = await deps.gitlab(stored.settings).mergeRequest(projectPath, iid);
  if (isFailure(observation)) return false;
  const me = stored.settings.me.username;
  const involved = observation.author.username === me || observation.reviewers.some((r) => r.user.username === me);
  if (!known && !involved) return false;
  const now = deps.now();
  const fresh = await load(deps.chrome);
  const cache = { ...fresh.cache, mrs: { ...fresh.cache.mrs, [key]: { observation, readAt: now } }, firstSeen: { ...fresh.cache.firstSeen, [key]: fresh.cache.firstSeen[key] ?? now } };
  if (!known && observation.state === 'opened') cache.mine = [...cache.mine, key];
  await save(deps.chrome, { cache });
  return true;
}
