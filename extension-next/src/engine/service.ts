// The local API of the service worker (plan E3.2): what the popup, the side panel, the full view and
// the panel on the page ask, and the actions a member's click starts. Every write to GitLab starts
// here, from a message a view sent after a click; no alarm reaches a writer (plan E3.4 AC4).
import type { Instant } from '../core/clock';
import { ACCESS, isFailure, isWriteFailure, type GroupRef, type ProjectRef, type SpaceRef, type WriteFailure } from '../gitlab/port';
import { emptyMemberFile, type Availability, type MemberFile, type TeamAgreement, type TeamFile } from '../teamspace/schemas';
import { createSpace, isAdmin, isDeveloper, memberOf, prune, updateMyFile, updateTeamFile } from '../teamspace/space';
import { agreementHistory, changesBetween, checkAgreement, checkOwn, normalisedInput, type AgreementInput, type Refusal } from './agreement';
import { applyBadge, badgeOf } from './badge';
import { commitChoices, type CommitChoice } from './choices';
import { boardOf, myFileOf, valuesOf } from './board';
import { deliveryStatus, dispatch, testNotification, type DeliveryStatus } from './dispatcher';
import { mrKey } from './evaluate';
import { DEFAULT_OWN, type Board, type InboxEntry, type Mode, type MrView, type NotificationPrefs, type OwnAgreement, type Settings, type Stored, type Theme } from './model';
import { forget, load, save } from './store';
import { readOne, syncMine, syncTeam, type Deps } from './sync';

export type Setup = 'address' | 'signin' | 'team' | 'ready';

export type PersonRow = {
  username: string;
  name: string;
  role: 'admin' | 'developer' | 'other';
  usesBalto: boolean;
  availability: Availability['state'] | null;
  awayUntil: Instant | null;
  openReviews: number;
  fileError: string | null;
};

export type Snapshot = {
  now: Instant;
  setup: Setup;
  base: string | null;
  me: Settings['me'];
  mode: Mode | null;
  space: { name: string; path: string; admin: boolean; developer: boolean } | null;
  spaces: SpaceRef[] | null;
  waiting: MrView[];
  mine: MrView[];
  needsReviewer: MrView[];
  team: MrView[];
  offUntil: Instant | null;
  readAt: Instant | null;
  failure: Stored['cache']['failure'];
  unreachableSince: Instant | null;
  gitlabVersion: string | null;
  spaceFailure: string | null;
  myFile: MemberFile;
  people: PersonRow[];
  teamFile: TeamFile | null;
  inbox: InboxEntry[];
  unread: number;
  notifications: { enabled: boolean; permission: 'granted' | 'denied'; prefs: NotificationPrefs; status: DeliveryStatus };
  /** The most pressing level of the MRs the member watches; the icon glows red at soon and late. */
  alert: Board['alert'];
  theme: Theme;
  /** Only my merge requests: the way of working in force, the member's own or the defaults. */
  own: OwnAgreement;
  /** UC-03 A1: the author has more MRs awaiting review than the agreement's limit. */
  authorLimit: { open: number; limit: number } | null;
  session: { until: Instant } | null;
  tokenSet: boolean;
  focus: { key: string; sheet: string | null } | null;
  commitChoices: CommitChoice[];
};

export type Message =
  | { type: 'snapshot' }
  | { type: 'setup:use'; base: string }
  | { type: 'setup:signin' }
  | { type: 'setup:alone' }
  | { type: 'setup:switch' }
  | { type: 'setup:space'; path: string }
  | { type: 'refresh' }
  | { type: 'page:mr'; projectPath: string; iid: number }
  | { type: 'mr'; key: string }
  | { type: 'act'; act: 'set_reviewer' | 'take' | 'reassign'; key: string; username: string }
  | { type: 'act'; act: 'hand_off'; key: string; username: string | null; wrongPerson: boolean }
  | { type: 'act'; act: 'commit'; key: string; by: Instant }
  | { type: 'act'; act: 'snooze'; key: string; until: Instant | null }
  | { type: 'availability'; availability: Availability }
  | { type: 'hours'; workingHours: MemberFile['workingHours'] }
  | { type: 'timeoff:add'; from: Instant; to: Instant }
  | { type: 'timeoff:remove'; index: number }
  | { type: 'settings'; notifications?: boolean; token?: string | null; prefs?: Partial<NotificationPrefs>; theme?: Theme; own?: OwnAgreement | null }
  | { type: 'notify:test' }
  | { type: 'forget' }
  | { type: 'inbox:read' }
  | { type: 'session'; minutes: number | null }
  | { type: 'focus'; key: string | null; sheet?: string | null }
  | { type: 'space:groups' }
  | { type: 'space:projects'; groupId: number }
  | { type: 'space:create'; groupId: number; name: string; projects: string[] }
  | { type: 'team:projects'; paths: string[] }
  | { type: 'team:agreement'; agreement: AgreementInput }
  | { type: 'agreement:check'; agreement: AgreementInput }
  | { type: 'agreement:history' };

/** What the agreement's editor shows beside the fields while the admin types. */
export type AgreementCheck = { refusal: Refusal | null; changes: string[] };

export type Answer = { ok: true; snapshot: Snapshot; data?: unknown } | { ok: false; error: string; snapshot: Snapshot };

export function setupOf(stored: Stored): Setup {
  const { settings, cache } = stored;
  if (!settings.base) return 'address';
  if (!settings.me || cache.failure?.kind === 'not_signed_in') return 'signin';
  if (!settings.mode) return 'team';
  return 'ready';
}

/** UC-03 A1: a prompt, not a block. Counts the member's own MRs that wait for a reviewer or a review. */
function authorLimitOf(stored: Stored, board: Board): Snapshot['authorLimit'] {
  const limit = valuesOf(stored).authorOpenMrLimit;
  if (limit === null || stored.settings.mode !== 'team') return null;
  const open = board.mine.filter((v) => v.role === 'author' && !v.draft && (v.state === 'waiting_for_review' || v.state === 'needs_reviewer')).length;
  return open > limit ? { open, limit } : null;
}

/** UC-03 E1, E2, and "Changes in this draft": a version that changes nothing is not published. */
function checkVersion(current: TeamAgreement | undefined, input: AgreementInput): AgreementCheck {
  const refusal = checkAgreement(input);
  const changes = current ? changesBetween(current, normalisedInput(input)) : [];
  return { refusal, changes };
}

function people(stored: Stored, board: Board): PersonRow[] {
  const space = stored.cache.space;
  if (!space || stored.settings.mode !== 'team') return [];
  const all = [...board.waiting, ...board.mine, ...board.needsReviewer, ...board.team];
  return space.members.map((m) => ({
    username: m.username,
    name: m.name,
    role: isAdmin(m) ? 'admin' : isDeveloper(m) ? 'developer' : 'other',
    usesBalto: m.file.value !== null,
    availability: m.file.value?.availability.state ?? null,
    awayUntil: m.file.value?.availability.until ?? null,
    // Counts only, never speed (rule 3).
    openReviews: all.filter((v) => v.state === 'waiting_for_review' && v.holders.some((h) => h.username === m.username)).length,
    fileError: m.file.error,
  }));
}

export async function snapshotOf(deps: Deps, stored?: Stored, spaces: SpaceRef[] | null = null): Promise<Snapshot> {
  const s = stored ?? (await load(deps.chrome));
  const now = deps.now();
  const board = boardOf(s, now);
  const me = s.settings.me?.username ?? '';
  const mine = memberOf(s.cache.space, me);
  const focus = ((await deps.chrome.storage.local.get('focus')).focus as Snapshot['focus']) ?? null;
  const permission = await deps.chrome.notifications.getPermissionLevel();
  // UX section 4, "Chrome no longer allows the address": Setup asks again.
  const allowed = s.settings.base ? await deps.chrome.permissions.contains({ origins: [`${s.settings.base}/*`] }) : true;
  if (spaces === null && setupOf(s) === 'team') {
    const found = await deps.gitlab(s.settings).spaces();
    spaces = isFailure(found) ? [] : found;
  }
  return {
    now,
    setup: allowed ? setupOf(s) : 'address',
    base: s.settings.base,
    me: s.settings.me,
    mode: s.settings.mode,
    space: s.settings.space && s.settings.mode === 'team' ? { name: s.cache.space?.team.value?.name ?? s.settings.space.name, path: s.settings.space.path, admin: isAdmin(mine), developer: mine ? isDeveloper(mine) : false } : null,
    spaces,
    waiting: board.waiting,
    mine: board.mine,
    needsReviewer: board.needsReviewer,
    team: board.team,
    offUntil: board.offUntil,
    readAt: s.cache.readAt,
    failure: s.cache.failure,
    unreachableSince: s.cache.unreachableSince,
    gitlabVersion: s.cache.gitlabVersion,
    spaceFailure: s.cache.spaceFailure,
    myFile: myFileOf(s),
    people: people(s, board),
    teamFile: s.settings.mode === 'team' ? (s.cache.space?.team.value ?? null) : null,
    inbox: s.log.inbox,
    unread: s.log.inbox.filter((e) => !e.read).length,
    notifications: { enabled: s.settings.notifications, permission, prefs: s.settings.prefs, status: deliveryStatus(s, now, permission) },
    alert: board.alert,
    theme: s.settings.theme,
    own: s.settings.own ?? DEFAULT_OWN,
    authorLimit: authorLimitOf(s, board),
    session: s.log.session && s.log.session.until > now ? s.log.session : null,
    tokenSet: Boolean(s.settings.token),
    focus,
    commitChoices: s.settings.me ? commitChoices(now, myFileOf(s), s.cache.space?.team.value?.holidays ?? []) : [],
  };
}

/** After anything changed: the icon, the notifications, and the panels on GitLab pages. */
export async function refreshSurfaces(deps: Deps): Promise<void> {
  await dispatch(deps);
  const stored = await load(deps.chrome);
  const badge = badgeOf(stored, boardOf(stored, deps.now()));
  if (!badge.glow) deps.pulse?.(false);
  await applyBadge(deps.chrome, badge);
  if (badge.glow) deps.pulse?.(true);
  if (stored.settings.base) {
    const tabs = await deps.chrome.tabs.query({ url: `${stored.settings.base}/*` });
    for (const tab of tabs) if (tab.id !== undefined) deps.chrome.tabs.sendMessage(tab.id, { type: 'balto:changed' }).catch(() => undefined);
  }
}

export const CONTENT_SCRIPT_ID = 'balto-gitlab';

/** The page script runs only on the address the member allowed (rule 21: no fixed address). */
export async function registerContentScript(deps: Deps, base: string): Promise<void> {
  const existing = await deps.chrome.scripting.getRegisteredContentScripts();
  if (existing.some((s) => s.id === CONTENT_SCRIPT_ID)) await deps.chrome.scripting.unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID] });
  await deps.chrome.scripting.registerContentScripts([{ id: CONTENT_SCRIPT_ID, js: ['content/content.js'], matches: [`${base}/*`], runAt: 'document_idle', persistAcrossSessions: true }]);
}

function findView(snapshot: { waiting: MrView[]; mine: MrView[]; needsReviewer: MrView[]; team: MrView[] }, key: string): MrView | undefined {
  return [...snapshot.waiting, ...snapshot.mine, ...snapshot.needsReviewer, ...snapshot.team].find((v) => v.key === key);
}

const splitKey = (key: string): { projectPath: string; iid: number } => ({ projectPath: key.slice(0, key.lastIndexOf('!')), iid: Number(key.slice(key.lastIndexOf('!') + 1)) });

/** Changes the member's own data: the member file in a team, this browser when alone. */
async function changeMine(deps: Deps, change: (file: MemberFile) => MemberFile): Promise<string | null> {
  const stored = await load(deps.chrome);
  const now = deps.now();
  const { settings } = stored;
  if (settings.mode === 'team' && settings.space && settings.me) {
    const result = await updateMyFile(deps.gitlab(settings), settings.space, settings.me.username, change, now);
    if ('kind' in result) return result.kind === 'needs_gitlab_tab' ? 'Open GitLab in a tab to save this for your team, then try again.' : `GitLab did not accept this: ${result.detail}`;
    // Keep the copy in this browser too, so the change shows before the next read of the space.
    const fresh = await load(deps.chrome);
    const space = fresh.cache.space;
    if (space) {
      const members = space.members.map((m) => (m.username === settings.me?.username ? { ...m, file: { ...m.file, value: result.file, blobId: null } } : m));
      await save(deps.chrome, { cache: { ...fresh.cache, space: { ...space, members } }, local: result.file });
    } else {
      await save(deps.chrome, { local: result.file });
    }
    return null;
  }
  await save(deps.chrome, { local: prune(change(stored.local ?? emptyMemberFile()), now) });
  return null;
}

function writeError(failure: WriteFailure | { kind: string; detail: string }): string {
  if (failure.kind === 'needs_gitlab_tab') return 'GitLab did not open in a tab for this. Open GitLab, then try again.';
  if (failure.kind === 'not_signed_in') return 'You are not signed in to GitLab.';
  return `GitLab did not accept this: ${failure.detail}`;
}

/** Sets the reviewers in GitLab, then reads the MR again, so the card changes when GitLab has answered. */
async function setReviewers(deps: Deps, key: string, usernames: string[]): Promise<string | null> {
  const stored = await load(deps.chrome);
  const gitlab = deps.gitlab(stored.settings);
  const ids: number[] = [];
  for (const username of usernames) {
    const known = stored.cache.space?.members.find((m) => m.username === username)?.id;
    const id = known ?? (await gitlab.userId(username));
    if (typeof id !== 'number') return writeError(id);
    ids.push(id);
  }
  const { projectPath, iid } = splitKey(key);
  const failure = await gitlab.setReviewers(projectPath, iid, ids);
  if (failure) return writeError(failure);
  await readOne(deps, projectPath, iid);
  return null;
}

async function act(deps: Deps, message: Extract<Message, { type: 'act' }>): Promise<string | null> {
  const stored = await load(deps.chrome);
  const me = stored.settings.me?.username;
  if (!me) return 'Balto is not set up.';
  const view = findView(boardOf(stored, deps.now()), message.key);
  if (!view) return 'Balto does not know this MR any more. Refresh and try again.';
  const others = view.holders.filter((h) => h.username !== me).map((h) => h.username);
  switch (message.act) {
    case 'set_reviewer':
      // UC-05, UC-25: the author sets the reviewer Balto suggested, or another.
      if (!view.actions.includes('set_reviewer') && view.role !== 'author') return 'Only the author sets the reviewer here.';
      return setReviewers(deps, message.key, [message.username]);
    case 'take':
      // UC-06 A4, A5.
      if (!view.actions.includes('take')) return 'This review cannot be taken now.';
      return setReviewers(deps, message.key, [me]);
    case 'reassign':
      // UC-09 step 3: the author moves the review on.
      if (!view.actions.includes('reassign')) return 'This review cannot be reassigned yet.';
      return setReviewers(deps, message.key, [message.username]);
    case 'hand_off': {
      // UC-07: the reviewer passes it on; "wrong person" is kept in the member file (UC-07 A3).
      if (!view.onMe) return 'This review is not yours to hand off.';
      if (message.wrongPerson) {
        const error = await changeMine(deps, (f) => ({ ...f, declined: [...f.declined, { project: view.projectPath, iid: view.iid, reason: 'wrong_person', at: deps.now() }] }));
        if (error) return error;
      }
      return setReviewers(deps, message.key, message.username ? [...others, message.username] : others);
    }
    case 'commit': {
      // UC-07 A1.
      if (!view.onMe) return 'This review is not yours.';
      const made = deps.now();
      return changeMine(deps, (f) => ({ ...f, commitments: [...f.commitments.filter((c) => !(c.project === view.projectPath && c.iid === view.iid && c.round === view.round)), { project: view.projectPath, iid: view.iid, round: view.round, by: message.by, made }] }));
    }
    case 'snooze': {
      // UC-07 A2: private to this browser.
      const log = { ...stored.log, snoozes: { ...stored.log.snoozes } };
      if (message.until) log.snoozes[message.key] = message.until;
      else delete log.snoozes[message.key];
      await save(deps.chrome, { log });
      return null;
    }
  }
}

async function chooseSpace(deps: Deps, mode: Mode, space: SpaceRef | null): Promise<void> {
  const stored = await load(deps.chrome);
  await save(deps.chrome, { settings: { ...stored.settings, mode, space }, cache: { ...stored.cache, space: null, team: [], teamReadAt: null, spaceFailure: null, teamWatchingSince: null } });
  await syncMine(deps);
  if (mode === 'team') {
    await syncTeam(deps);
    // UC-30 A1: hours kept in this browser move to the member file when the member has none yet.
    const after = await load(deps.chrome);
    const me = after.settings.me?.username;
    const own = memberOf(after.cache.space, me ?? '');
    if (own && own.file.value === null && own.file.error === null && own.accessLevel >= ACCESS.developer) {
      const local = after.local ?? emptyMemberFile();
      await changeMine(deps, () => local);
    }
  }
}

/** Messages that change nothing: they do not run the dispatcher, so an open view is not redrawn under the member's typing. */
const READ_ONLY = new Set<Message['type']>(['snapshot', 'mr', 'focus', 'agreement:check', 'agreement:history']);

export async function handle(deps: Deps, message: Message): Promise<Answer> {
  let error: string | null = null;
  let data: unknown;
  let spaces: SpaceRef[] | null = null;
  switch (message.type) {
    case 'snapshot':
      break;
    case 'setup:use': {
      // UC-28 step 2: the popup asked Chrome during the member's click; here the address is kept.
      const base = message.base.replace(/\/+$/, '');
      const stored = await load(deps.chrome);
      await save(deps.chrome, { settings: { ...stored.settings, base, me: null, mode: null, space: null }, cache: { ...stored.cache, failure: null } });
      await registerContentScript(deps, base);
      return handle(deps, { type: 'setup:signin' });
    }
    case 'setup:signin': {
      // UC-28 step 3.
      const stored = await load(deps.chrome);
      if (!stored.settings.base) break;
      const gitlab = deps.gitlab(stored.settings);
      const me = await gitlab.me();
      if (isFailure(me)) {
        error = me.kind === 'gitlab_unavailable' ? 'GitLab cannot be reached.' : me.detail;
        await save(deps.chrome, { cache: { ...stored.cache, failure: me } });
        break;
      }
      if (me === null) {
        await save(deps.chrome, { settings: { ...stored.settings, me: null }, cache: { ...stored.cache, failure: { kind: 'not_signed_in', detail: 'Not signed in to GitLab.' } } });
        break;
      }
      const changed = stored.settings.me && stored.settings.me.username !== me.username;
      await save(deps.chrome, { settings: { ...stored.settings, me, ...(changed ? { mode: null, space: null } : {}) }, cache: changed ? { ...stored.cache, mrs: {}, mine: [], team: [], failure: null } : { ...stored.cache, failure: null } });
      const found = await gitlab.spaces();
      spaces = isFailure(found) ? [] : found;
      break;
    }
    case 'setup:alone':
      await chooseSpace(deps, 'alone', null);
      break;
    case 'setup:switch': {
      // Settings, Switch team: back to Setup's step 3; the cache of the member's own MRs stays.
      const stored = await load(deps.chrome);
      await save(deps.chrome, { settings: { ...stored.settings, mode: null, space: null }, cache: { ...stored.cache, space: null, team: [], spaceFailure: null, teamWatchingSince: null } });
      break;
    }
    case 'setup:space': {
      const stored = await load(deps.chrome);
      const space = await deps.gitlab(stored.settings).space(message.path);
      if (isFailure(space)) {
        error = `${message.path} cannot be read: ${space.detail}`;
        break;
      }
      await chooseSpace(deps, 'team', space);
      break;
    }
    case 'refresh':
      await syncMine(deps);
      await syncTeam(deps);
      break;
    case 'page:mr':
      await readOne(deps, message.projectPath, message.iid);
      break;
    case 'mr':
      break;
    case 'act':
      error = await act(deps, message);
      break;
    case 'availability':
      error = await changeMine(deps, (f) => ({ ...f, availability: message.availability }));
      break;
    case 'hours':
      error = await changeMine(deps, (f) => ({ ...f, workingHours: message.workingHours }));
      break;
    case 'timeoff:add':
      if (!(message.from < message.to)) {
        error = 'The time off must end after it starts.';
        break;
      }
      error = await changeMine(deps, (f) => ({ ...f, timeOff: [...f.timeOff, { from: message.from, to: message.to }].sort((a, b) => (a.from < b.from ? -1 : 1)) }));
      break;
    case 'timeoff:remove':
      error = await changeMine(deps, (f) => ({ ...f, timeOff: f.timeOff.filter((_, i) => i !== message.index) }));
      break;
    case 'settings': {
      const stored = await load(deps.chrome);
      // "My way of working" is checked like a team's agreement (UC-03 E1).
      const refusal = message.own ? checkOwn(message.own) : null;
      if (refusal) {
        error = refusal.message;
        break;
      }
      const next: Settings = { ...stored.settings };
      if (message.notifications !== undefined) next.notifications = message.notifications;
      if (message.token !== undefined) next.token = message.token?.trim() || null;
      if (message.prefs !== undefined) next.prefs = { ...stored.settings.prefs, ...message.prefs };
      if (message.theme !== undefined) next.theme = message.theme;
      if (message.own !== undefined) next.own = message.own ? { ...message.own, urgentLabel: message.own.urgentLabel.trim() } : null;
      await save(deps.chrome, { settings: next });
      break;
    }
    case 'notify:test': {
      const result = await testNotification(deps);
      if (result.permission !== 'granted') error = 'Chrome blocks Balto\'s notifications. Allow them for Chrome in your system settings.';
      else if (result.failure) error = `Chrome did not show it: ${result.failure}`;
      data = result;
      break;
    }
    case 'forget': {
      // E1.4 AC4: storage and cache emptied; the page script and the address go too.
      await deps.chrome.scripting.unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID] }).catch(() => undefined);
      await forget(deps.chrome);
      break;
    }
    case 'inbox:read': {
      const stored = await load(deps.chrome);
      await save(deps.chrome, { log: { ...stored.log, inbox: stored.log.inbox.map((e) => ({ ...e, read: true })) } });
      break;
    }
    case 'session': {
      const stored = await load(deps.chrome);
      const until = message.minutes ? new Date(Date.parse(deps.now()) + message.minutes * 60_000).toISOString() : null;
      await save(deps.chrome, { log: { ...stored.log, session: until ? { until } : null } });
      break;
    }
    case 'focus':
      await deps.chrome.storage.local.set({ focus: message.key ? { key: message.key, sheet: message.sheet ?? null } : null });
      break;
    case 'space:groups': {
      const stored = await load(deps.chrome);
      const groups = await deps.gitlab(stored.settings).groups();
      if (isFailure(groups)) error = groups.detail;
      else data = groups satisfies GroupRef[];
      break;
    }
    case 'space:projects': {
      const stored = await load(deps.chrome);
      const projects = await deps.gitlab(stored.settings).groupProjects(message.groupId);
      if (isFailure(projects)) error = projects.detail;
      else data = projects satisfies ProjectRef[];
      break;
    }
    case 'space:create': {
      // UC-29.
      const stored = await load(deps.chrome);
      if (!stored.settings.me) break;
      const gitlab = deps.gitlab(stored.settings);
      const existing = await gitlab.spaces();
      const result = await createSpace(gitlab, { groupId: message.groupId, name: message.name.trim(), me: stored.settings.me.username, projects: message.projects, now: deps.now() });
      if ('kind' in result) {
        // UC-29 A1: a space that exists already is offered instead.
        const found = isFailure(existing) ? [] : existing;
        error = found.length > 0 && /taken/.test(result.detail) ? `A team space exists already: ${found.map((s) => s.path).join(', ')}. Open it from Setup.` : writeError(result);
        break;
      }
      data = result.created;
      await chooseSpace(deps, 'team', result.ref);
      break;
    }
    case 'team:projects': {
      const stored = await load(deps.chrome);
      if (!stored.settings.space) break;
      const result = await updateTeamFile(deps.gitlab(stored.settings), stored.settings.space, (t) => ({ ...t, projects: message.paths.map((path) => ({ path })) }), 'Balto: the projects the team tracks');
      if (isWriteFailure(result)) error = writeError(result);
      else await syncTeam(deps);
      break;
    }
    case 'agreement:check': {
      const stored = await load(deps.chrome);
      data = checkVersion(stored.cache.space?.team.value?.agreement, message.agreement) satisfies AgreementCheck;
      break;
    }
    case 'team:agreement': {
      // UC-03 step 3: a new version, published as a commit of team.json. GitLab decides who may write it.
      const stored = await load(deps.chrome);
      if (!stored.settings.space || !stored.settings.me) break;
      const current = stored.cache.space?.team.value?.agreement;
      const check = checkVersion(current, message.agreement);
      if (check.refusal) {
        error = check.refusal.message;
        break;
      }
      if (current && check.changes.length === 0) {
        error = `Nothing changes against version ${current.version}.`;
        break;
      }
      const me = stored.settings.me.username;
      const values = normalisedInput(message.agreement);
      let published = 0;
      const result = await updateTeamFile(
        deps.gitlab(stored.settings),
        stored.settings.space,
        (t) => {
          published = t.agreement.version + 1;
          return { ...t, agreement: { ...values, version: published, publishedAt: deps.now(), publishedBy: me } };
        },
        `Balto: working agreement, version by ${me}`,
      );
      if (isWriteFailure(result)) error = writeError(result);
      else {
        data = { version: published };
        await syncTeam(deps);
      }
      break;
    }
    case 'agreement:history': {
      const stored = await load(deps.chrome);
      if (!stored.settings.space) {
        data = [];
        break;
      }
      const history = await agreementHistory(deps.gitlab(stored.settings), stored.settings.space);
      if (isFailure(history)) error = `The history cannot be read from GitLab: ${history.detail}`;
      else data = history;
      break;
    }
  }
  if (!READ_ONLY.has(message.type)) await refreshSurfaces(deps);
  const snapshot = await snapshotOf(deps, undefined, spaces);
  return error ? { ok: false, error, snapshot } : { ok: true, snapshot, ...(data !== undefined ? { data } : {}) };
}

export { mrKey };
