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
import { forgetClaude } from './claude';
import { boardOf, jiraBaseOf, myFileOf, valuesOf } from './board';
import { treeOf, type TicketGroup } from './tree';
import { queueOf, type Queue } from './queue';
import { commentCount, openComments } from './comments';
import { COMMENTS, deliveryStatus, dispatch, testNotification, withdrawAll, type DeliveryStatus } from './dispatcher';
import { isOffToday, mrKey } from './evaluate';
import { homeLinks, type HomeLinks } from '../gitlab/links';
import { allViews, DEFAULT_OWN, EMPTY_LOG, type Board, type Host, type IconOpens, type InboxGroup, type Log, type Mode, type MrView, type NotificationPrefs, type OwnAgreement, type Settings, type Stored, type Theme } from './model';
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
  /** On time off, away, or on a day they do not work: Balto assigns them no review (rule 17). Never the reason. */
  off: boolean;
};

export type Snapshot = {
  now: Instant;
  /** Where Balto runs. It decides words and which panels of Settings exist, never a rule. */
  host: Host;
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
  /** UC-31 and UC-07 A2: hidden by the member, each in no other list. */
  dismissed: MrView[];
  snoozed: MrView[];
  /** GitLab's own pages (UC-06 A6); null before an address is allowed. */
  links: HomeLinks | null;
  /** Tracked projects that are archived in GitLab, and so not read (UC-21 A2). */
  archivedProjects: string[];
  /** What a click on the toolbar icon opens (UC-28 A1). */
  iconOpens: IconOpens;
  /** The Overview: the member's own open MRs as trees of branches, under their Jira ticket. */
  tree: TicketGroup[];
  /** The human in the loop (UX section 13): the member's decisions, and every MR counted by stage. */
  queue: Queue;
  /** The Jira address in force, and whether the member set it in this browser. */
  jira: { url: string | null; own: boolean };
  /** UC-37 A10: the member turned the Claude tab on in Settings. Only Chrome has the tab. */
  claudeTab: boolean;
  offUntil: Instant | null;
  readAt: Instant | null;
  failure: Stored['cache']['failure'];
  unreachableSince: Instant | null;
  gitlabVersion: string | null;
  spaceFailure: string | null;
  myFile: MemberFile;
  people: PersonRow[];
  teamFile: TeamFile | null;
  /** One group for each MR, newest first, with the MR as it stands now (UX section 12.13). The groups of comments are among them, marked. */
  inbox: InboxGroup[];
  /** Unread entries, not counting comments: the Inbox's dot and number. */
  unread: number;
  /** UC-09 A6: the Inbox's "Comments" filter: the open comments on the member's MRs now, and whether an entry of them is unread. */
  comments: { open: number; unread: boolean };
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
  | { type: 'act'; act: 'dismiss' | 'restore'; key: string }
  /** UC-31 A4: every MR of one ticket in one step. `until` only with "snooze"; null wakes them. */
  | { type: 'ticket'; act: 'dismiss' | 'restore' | 'snooze'; keys: string[]; until?: Instant | null }
  | { type: 'availability'; availability: Availability }
  | { type: 'hours'; workingHours: MemberFile['workingHours'] }
  | { type: 'timeoff:add'; from: Instant; to: Instant }
  | { type: 'timeoff:remove'; index: number }
  | { type: 'settings'; notifications?: boolean; token?: string | null; prefs?: Partial<NotificationPrefs>; theme?: Theme; own?: OwnAgreement | null; iconOpens?: IconOpens; jiraUrl?: string | null; claudeTab?: boolean }
  | { type: 'notify:test' }
  | { type: 'forget' }
  /** Marks the Inbox read; with `comments`, only the entries under "Comments", and without it, every other one (UC-09 A6). */
  | { type: 'inbox:read'; comments?: boolean }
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

function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin.toLowerCase() === new URL(b).origin.toLowerCase();
  } catch {
    return false;
  }
}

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

function people(stored: Stored, board: Board, now: Instant): PersonRow[] {
  const space = stored.cache.space;
  if (!space || stored.settings.mode !== 'team') return [];
  const all = allViews(board);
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
    off: isOffToday(m.file.value, space.team.value?.holidays ?? [], now),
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
    host: deps.host ?? 'chrome',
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
    dismissed: board.dismissed,
    snoozed: board.snoozed,
    links: s.settings.base ? homeLinks(s.settings.base, s.settings.mode === 'team' ? (s.settings.space?.path ?? null) : null) : null,
    archivedProjects: s.settings.mode === 'team' ? (s.cache.space?.team.value?.projects ?? []).map((p) => p.path).filter((path) => s.cache.archived[path]?.archived === true) : [],
    iconOpens: s.settings.iconOpens,
    // The member's own MRs only: what others wrote is on Home, where it is a decision or a number.
    tree: treeOf(board.mine, jiraBaseOf(s)),
    queue: queueOf(board),
    jira: { url: jiraBaseOf(s), own: s.settings.jiraUrl !== null },
    claudeTab: s.settings.claudeTab,
    offUntil: board.offUntil,
    readAt: s.cache.readAt,
    failure: s.cache.failure,
    unreachableSince: s.cache.unreachableSince,
    gitlabVersion: s.cache.gitlabVersion,
    spaceFailure: s.cache.spaceFailure,
    myFile: myFileOf(s),
    people: people(s, board, now),
    teamFile: s.settings.mode === 'team' ? (s.cache.space?.team.value ?? null) : null,
    inbox: inboxOf(s.log, board, openComments(board, s.cache.threads)),
    unread: s.log.inbox.filter((e) => !e.read && e.kind !== COMMENTS).length,
    comments: { open: commentCount(openComments(board, s.cache.threads)), unread: s.log.inbox.some((e) => !e.read && e.kind === COMMENTS) },
    notifications: { enabled: s.settings.notifications, permission, prefs: s.settings.prefs, status: deliveryStatus(s, now, permission, deps.host) },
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

/**
 * The entries of the Inbox, one group for each MR, each with the MR as it stands now and nothing older
 * (UX section 12.13). The comments on an MR are a group of their own, with how many are open now
 * (UC-09 A6): with none left open, nothing is left to do.
 */
export function inboxOf(log: Log, board: Board, open: Record<string, string[]> = {}): InboxGroup[] {
  const views = allViews(board);
  const groups = new Map<string, InboxGroup>();
  for (const entry of log.inbox) {
    const comments = entry.kind === COMMENTS && entry.mr !== null;
    // The digest and the list before the weekend are about no single MR: each is its own group.
    const id = comments ? `${COMMENTS}|${entry.mr}` : (entry.mr ?? entry.id);
    const group = groups.get(id);
    if (group) {
      group.entries.push(entry);
      group.unread ||= !entry.read;
      continue;
    }
    const view = entry.mr ? (views.find((v) => v.key === entry.mr) ?? null) : null;
    const count = comments ? (open[entry.mr ?? '']?.length ?? 0) : null;
    const needsMe = view !== null && !view.dismissedAt && (comments ? (count ?? 0) > 0 : view.onMe || (view.role === 'author' && view.state === 'needs_reviewer') || view.actions.includes('reassign'));
    groups.set(id, { id, mr: entry.mr, comments: count, entries: [entry], view, settled: (entry.mr !== null && view === null) || count === 0, needsMe, unread: !entry.read });
  }
  return [...groups.values()];
}

/**
 * What a click on the toolbar icon opens (UC-28 A1, plan E4b.10): the side panel once Setup is
 * done, unless the member chose the popup. Until then, and when the sign-in is lost, the popup:
 * Setup lives there. Chrome opens the panel itself, so the member's click is not lost.
 */
export async function applyIconClick(deps: Deps, stored: Stored): Promise<void> {
  const allowed = stored.settings.base ? await deps.chrome.permissions.contains({ origins: [`${stored.settings.base}/*`] }) : true;
  const panel = allowed && setupOf(stored) === 'ready' && stored.settings.iconOpens === 'panel' && Boolean(deps.chrome.sidePanel?.setPanelBehavior) && Boolean(deps.chrome.action.setPopup);
  try {
    await deps.chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: panel });
    await deps.chrome.action.setPopup?.({ popup: panel ? '' : POPUP });
  } catch {
    // A browser that refuses the side panel keeps the popup.
    await deps.chrome.action.setPopup?.({ popup: POPUP }).catch(() => undefined);
  }
}
const POPUP = 'ui/popup/popup.html';

/**
 * UC-31: keeps what the member hid in step with GitLab. A dismissed MR that became their move anew
 * returns (A2); what is no longer open is forgotten (A3), and so is a snooze whose moment has passed.
 */
export async function settleHidden(deps: Deps): Promise<void> {
  const stored = await load(deps.chrome);
  const now = deps.now();
  const { log, cache } = stored;
  const board = boardOf(stored, now);
  const open = (key: string) => cache.mrs[key]?.observation.state === 'opened' && (cache.mine.includes(key) || cache.team.includes(key));
  const dismissed = Object.fromEntries(Object.entries(log.dismissed).filter(([key]) => open(key) && !board.returnedKeys.includes(key)));
  const returned = Object.fromEntries([...Object.entries(log.returned), ...board.returnedKeys.map((key) => [key, now] as [string, Instant])].filter(([key]) => open(key)));
  const snoozes = Object.fromEntries(Object.entries(log.snoozes).filter(([key, until]) => until > now && open(key)));
  const same = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);
  if (same(dismissed, log.dismissed) && same(returned, log.returned) && same(snoozes, log.snoozes)) return;
  await save(deps.chrome, { log: { ...log, dismissed, returned, snoozes } });
}

/** After anything changed: the icon, the notifications, and the panels on GitLab pages. */
export async function refreshSurfaces(deps: Deps): Promise<void> {
  await settleHidden(deps);
  await dispatch(deps);
  const stored = await load(deps.chrome);
  const badge = badgeOf(stored, boardOf(stored, deps.now()));
  if (!badge.glow) deps.pulse?.(false);
  await applyBadge(deps.chrome, badge);
  if (badge.glow) deps.pulse?.(true);
  await applyIconClick(deps, stored);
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

function findView(board: Board, key: string): MrView | undefined {
  return allViews(board).find((v) => v.key === key);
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
  // Rule 17: a review is never assigned to someone on time off or on a day they do not work.
  const target = 'username' in message && message.username && message.username !== me ? stored.cache.space?.members.find((m) => m.username === message.username) : undefined;
  if (target && isOffToday(target.file.value, stored.cache.space?.team.value?.holidays ?? [], deps.now())) return `${target.name} is off. Balto does not assign a review to someone who is off.`;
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
    case 'dismiss': {
      // UC-31: private to this browser. Nothing is sent to GitLab and nothing is saved for the team.
      if (view.dismissedAt) return null;
      const returned = { ...stored.log.returned };
      delete returned[message.key];
      await save(deps.chrome, { log: { ...stored.log, returned, dismissed: { ...stored.log.dismissed, [message.key]: { at: deps.now(), round: view.round, held: view.onMe } } } });
      return null;
    }
    case 'restore': {
      // UC-31 A1.
      const dismissed = { ...stored.log.dismissed };
      delete dismissed[message.key];
      await save(deps.chrome, { log: { ...stored.log, dismissed } });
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
      // Rule 20: a token is for the GitLab it was given for. Another address, GitLab.com or the company's, never receives it.
      const token = stored.settings.base && sameOrigin(stored.settings.base, base) ? stored.settings.token : null;
      await save(deps.chrome, { settings: { ...stored.settings, base, token, me: null, mode: null, space: null }, cache: { ...stored.cache, failure: null } });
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
      // UC-28 E6: another person. What the first one was told and what they hid, their session and their
      // own hours are theirs: the notifications on screen are withdrawn, the log and the local file forgotten.
      if (changed) await withdrawAll(deps);
      await save(deps.chrome, {
        settings: { ...stored.settings, me, ...(changed ? { mode: null, space: null } : {}) },
        cache: changed ? { ...stored.cache, mrs: {}, mine: [], team: [], failure: null } : { ...stored.cache, failure: null },
        ...(changed ? { log: EMPTY_LOG, local: null } : {}),
      });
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
      // Refresh also asks again which projects are archived.
      await syncMine(deps, { force: true });
      await syncTeam(deps, { force: true });
      break;
    case 'page:mr':
      await readOne(deps, message.projectPath, message.iid);
      break;
    case 'mr':
      break;
    case 'act':
      error = await act(deps, message);
      break;
    case 'ticket':
      // UC-31 A4: the same as the act on each MR, one after the other; private to this browser.
      if (message.keys.length === 0) error = 'No merge request was named.';
      for (const key of message.keys) {
        error ??= await act(deps, message.act === 'snooze' ? { type: 'act', act: 'snooze', key, until: message.until ?? null } : { type: 'act', act: message.act, key });
      }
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
      // Rule 21: the Jira address is the member's own entry, never a fixed one.
      const jira = message.jiraUrl?.trim().replace(/\/+$/, '') || null;
      if (jira && !/^https?:\/\/[^\s/]+(\/[^\s]*)?$/.test(jira)) {
        error = 'A Jira address starts with https:// or http://.';
        break;
      }
      const next: Settings = { ...stored.settings };
      if (message.jiraUrl !== undefined) next.jiraUrl = jira;
      if (message.notifications !== undefined) next.notifications = message.notifications;
      if (message.token !== undefined) next.token = message.token?.trim() || null;
      if (message.prefs !== undefined) next.prefs = { ...stored.settings.prefs, ...message.prefs };
      if (message.theme !== undefined) next.theme = message.theme;
      if (message.iconOpens !== undefined) next.iconOpens = message.iconOpens;
      if (message.own !== undefined) next.own = message.own ? { ...message.own, urgentLabel: message.own.urgentLabel.trim() } : null;
      if (message.claudeTab !== undefined) next.claudeTab = message.claudeTab;
      await save(deps.chrome, { settings: next });
      // UC-37 A10: turned off, the address and the code are forgotten, as "Disconnect" does.
      if (message.claudeTab === false) await forgetClaude(deps.chrome);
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
      const under = message.comments === true;
      await save(deps.chrome, { log: { ...stored.log, inbox: stored.log.inbox.map((e) => ((e.kind === COMMENTS) === under ? { ...e, read: true } : e)) } });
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

export { isOffToday, mrKey };
