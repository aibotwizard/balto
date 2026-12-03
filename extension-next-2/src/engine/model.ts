// What extension-next keeps in chrome.storage.local, and the board it shows. Each browser keeps
// only what it read from GitLab and what its own member decided; nothing here is shared except
// through the team space.
import type { Instant } from '../core/clock';
import type { MrState, MrObservation } from '../core/timeline';
import type { MrLinks } from '../gitlab/links';
import type { GitLabUser, ReaderFailure, SpaceRef } from '../gitlab/port';
import type { MemberFile } from '../teamspace/schemas';
import type { SpaceState } from '../teamspace/space';

export type Mode = 'alone' | 'team';

export type Settings = {
  /** The GitLab address the member allowed, scheme, host and sub-path, no trailing slash. */
  base: string | null;
  /** Decision N2: a GitLab access token, only when the session does not work. Never leaves the service worker. */
  token: string | null;
  me: GitLabUser | null;
  mode: Mode | null;
  space: SpaceRef | null;
  notifications: boolean;
  /** Which notifications, and how they appear on the desktop. */
  prefs: NotificationPrefs;
  theme: Theme;
  /** Only my merge requests: the member's own way of working. Null uses the defaults. A team's agreement replaces it. */
  own: OwnAgreement | null;
  /** What a click on the toolbar icon opens once Setup is done (UC-28 A1). */
  iconOpens: IconOpens;
  /** The Jira address tickets open at, set by the member in this browser. A team's own address is used when this is empty. */
  jiraUrl: string | null;
  /** UC-37 A10: the Claude tab, in Chrome. Off until the member turns it on; while off, nothing is asked of this computer. */
  claudeTab: boolean;
};

export type IconOpens = 'panel' | 'popup';

export type NotificationPrefs = {
  /** Reviews waiting on me: asked, past the target, my commitment missed. */
  reviews: boolean;
  /** My own MRs: no reviewer yet, no answer, changes asked, approved. */
  myMrs: boolean;
  digest: boolean;
  weekend: boolean;
  /** The system's notification sound. */
  sound: boolean;
  /** Stays on screen until the member clicks it or closes it. */
  keep: boolean;
};

/** Where Balto runs: the Chrome extension, or the VS Code extension (docs/extension-next/vscode.md). Views choose words by it; no rule depends on it. */
export type Host = 'chrome' | 'vscode';

export const DEFAULT_PREFS: NotificationPrefs = { reviews: true, myMrs: true, digest: true, weekend: true, sound: true, keep: false };

export type Theme = 'system' | 'light' | 'dark';

export type OwnAgreement = {
  responseTargetHours: number;
  escalationBufferHours: number;
  reminderCapPerDay: number;
  digestTime: string;
  preWeekendTime: string;
  urgentLabel: string;
};

export const DEFAULT_OWN: OwnAgreement = { responseTargetHours: 4, escalationBufferHours: 2, reminderCapPerDay: 3, digestTime: '09:00', preWeekendTime: '15:00', urgentLabel: 'urgent' };

export const NO_SETTINGS: Settings = { base: null, token: null, me: null, mode: null, space: null, notifications: true, prefs: DEFAULT_PREFS, theme: 'system', own: null, iconOpens: 'panel', jiraUrl: null, claudeTab: false };

export type CachedMr = { observation: MrObservation; readAt: Instant };

export type Cache = {
  mrs: Record<string, CachedMr>;
  /** Keys of the open MRs where the member reviews or wrote it. */
  mine: string[];
  /** Keys of the open MRs of the team's projects. */
  team: string[];
  /** When Balto first saw each MR: reminders due before it are not sent. */
  firstSeen: Record<string, Instant>;
  readAt: Instant | null;
  teamReadAt: Instant | null;
  failure: ReaderFailure | null;
  unreachableSince: Instant | null;
  gitlabVersion: string | null;
  space: SpaceState | null;
  spaceFailure: string | null;
  /**
   * The first read of the member's own MRs, and of the team's after joining. MRs found in that read
   * were already waiting before Balto watched: their past moments are not told afterwards. An MR
   * that appears later, for example while Chrome was closed, is told when Balto sees it.
   */
  watchingSince: Instant | null;
  teamWatchingSince: Instant | null;
  /** Whether each project is archived in GitLab, from its own record, and when that was read (UC-30 E1). */
  archived: Record<string, { archived: boolean; readAt: Instant }>;
  /**
   * UC-24 A9: for each of the member's own open MRs, the threads others started that can be resolved,
   * as their ids and whether each is resolved, and the MR's `updated_at` when they were read. No text.
   */
  threads: Record<string, { updatedAt: string; threads: KnownThread[] }>;
};

/** A thread someone else started on the member's MR, as Balto keeps it: its id and whether it is resolved (rule 2). */
export type KnownThread = { id: string; resolved: boolean };

export const EMPTY_CACHE: Cache = { mrs: {}, mine: [], team: [], firstSeen: {}, readAt: null, teamReadAt: null, failure: null, unreachableSince: null, gitlabVersion: null, space: null, spaceFailure: null, watchingSince: null, teamWatchingSince: null, archived: {}, threads: {} };

/**
 * One reminder as the Inbox keeps it. `kind` is the reminder's step, `event` its sentence without the
 * MR's title. An entry kept before these existed has neither and is shown with its old sentence.
 */
export type InboxEntry = { id: string; at: Instant; mr: string | null; title: string; message: string; read: boolean; kind?: string; event?: string; mrTitle?: string };

/** The entries about one MR, newest first, with the MR as it stands now (UX section 12.13). */
export type InboxGroup = {
  /** The group's own id: the MR's key, `comments|<key>` for its comments (UC-09 A6), or the entry's id for the digest. */
  id: string;
  mr: string | null;
  /** UC-09 A6: a group of comments shows under "Comments" only, with the open comments of its MR now; null for every other group. */
  comments: number | null;
  entries: InboxEntry[];
  /** The MR now; null when it is merged, closed or no longer shown to the member. */
  view: MrView | null;
  /** Nothing is left to do: the entry is dimmed and offers nothing. */
  settled: boolean;
  /** It is the member's move now. */
  needsMe: boolean;
  unread: boolean;
};

/** An MR the member dismissed (UC-31): when, in which round, and whether they held it then. No text. */
export type Dismissal = { at: Instant; round: number; held: boolean };

export type Log = {
  /**
   * Reminder keys already decided, with when. One notification settles every due moment of its MR:
   * the latest moment carries what became of the notification, the others are `earlier`.
   * - `shown`: on the desktop, and counted against the daily cap.
   * - `urgent`: on the desktop, urgent, and not counted.
   * - `held_cap`: over the daily cap: in the Inbox, not on the desktop.
   * - `off`: notifications or this kind turned off, or blocked by the host: in the Inbox, not on the desktop.
   * - `failed`: the host refused it: in the Inbox. `stale`: not told any more.
   * An entry kept by an earlier version is `shown` or `held_cap` for each moment; it is read as it is.
   */
  done: Record<string, { at: Instant; outcome: 'shown' | 'urgent' | 'earlier' | 'held_cap' | 'stale' | 'off' | 'failed' }>;
  /** The notification on screen for each MR, so a newer one replaces it and a finished one is withdrawn. */
  onScreen: Record<string, { step: string; at: Instant }>;
  inbox: InboxEntry[];
  /** The Bern days the digest and the list before the weekend were sent. */
  digestDay: string | null;
  weekendDay: string | null;
  snoozes: Record<string, Instant>;
  /** UC-31: hidden from this member's lists in this browser until restored or asked again. */
  dismissed: Record<string, Dismissal>;
  /** UC-31 A2: dismissed MRs that came back by themselves, and when. */
  returned: Record<string, Instant>;
  session: { until: Instant } | null;
  /** The last notification Chrome refused to show, for Settings. */
  lastFailure: { at: Instant; detail: string } | null;
  /** UC-09 A6: for each of the member's MRs, the ids of the open comments the Inbox already told. No text. */
  comments: Record<string, string[]>;
};

export const EMPTY_LOG: Log = { done: {}, onScreen: {}, inbox: [], digestDay: null, weekendDay: null, snoozes: {}, dismissed: {}, returned: {}, session: null, lastFailure: null, comments: {} };

export type Stored = { settings: Settings; cache: Cache; log: Log; local: MemberFile | null };

// ---- the board, as the views get it ----

export type PersonView = { username: string; name: string; member: boolean; usesBalto: boolean };

export type Clock =
  | { kind: 'left'; minutes: number }
  | { kind: 'late'; minutes: number }
  | { kind: 'since'; minutes: number }
  | { kind: 'none' };

/**
 * How pressing an MR is under the working agreement: on time, due soon (the last part of the
 * response target, see `soonWindow`), or past the target. `none` has no clock against a target.
 */
export type Level = 'none' | 'ok' | 'soon' | 'late';

export type MrAction = 'review' | 'commit' | 'cant_review' | 'snooze' | 'take' | 'set_reviewer' | 'reassign' | 'answer' | 'open' | 'dismiss' | 'restore';

export type Suggestion = { username: string; name: string; today: number; week: number };

export type MrView = {
  key: string;
  projectPath: string;
  iid: number;
  title: string;
  webUrl: string;
  /** The branches: an MR whose target is another MR's source follows it (the Overview's tree). */
  sourceBranch: string;
  targetBranch: string;
  author: PersonView;
  /** UC-35: GitLab marks the account that opened it as a bot. A label only: no rule, clock or order reads it. */
  byAgent: boolean;
  ticket: string | null;
  pipeline: MrObservation['pipeline'];
  draft: boolean;
  urgent: boolean;
  state: MrState;
  holders: PersonView[];
  holderKind: 'author' | 'reviewers' | 'automation' | 'nobody' | 'none';
  /** UC-10 step 1: the named reviewers whose answer waits on the author. Empty once the author handed it back. */
  answeredBy: PersonView[];
  /** How the member is involved. */
  role: 'reviewer' | 'author' | 'other';
  /** The member holds it: it is their move. */
  onMe: boolean;
  clock: Clock;
  /** Working minutes the current holder has held it. */
  heldMinutes: number;
  /** The colour of its clock: from the agreement's response target, or the member's own commitment. */
  level: Level;
  /** UC-07 A1: the member's own promise in this round. */
  commitment: Instant | null;
  round: number;
  suggestion: Suggestion | null;
  snoozedUntil: Instant | null;
  /** UC-31: when the member dismissed it; null when it is in their lists. */
  dismissedAt: Instant | null;
  /** UC-31 A2: it was dismissed and came back because it became the member's move anew. */
  returned: boolean;
  /** GitLab's own pages for this MR (UC-06 A6). */
  links: MrLinks;
  readAt: Instant;
  actions: MrAction[];
};

export type Board = {
  waiting: MrView[];
  mine: MrView[];
  needsReviewer: MrView[];
  team: MrView[];
  /** UC-31: dismissed by the member; in no other list. */
  dismissed: MrView[];
  /** UC-07 A2: reviews hidden until a moment; in no other list. */
  snoozed: MrView[];
  /** UC-31 A2: dismissed MRs that became the member's move anew at this evaluation. */
  returnedKeys: string[];
  /** Outside the member's working hours, on time off, or away: until when. */
  offUntil: Instant | null;
  /** Each MR's reminders for the member, for the dispatcher. */
  planned: Planned[];
  /** The most pressing level of the MRs the member watches: the reviews on them and their own MRs in review. */
  alert: Level;
  holdersByKey: Record<string, string>;
};

export type Planned = { key: string; mr: string; step: string; dueAt: Instant; urgent: boolean };

/** Every MR of a board, also the snoozed and the dismissed ones. */
export const allViews = (b: Pick<Board, 'waiting' | 'mine' | 'needsReviewer' | 'team' | 'dismissed' | 'snoozed'>): MrView[] => [...b.waiting, ...b.mine, ...b.needsReviewer, ...b.team, ...b.snoozed, ...b.dismissed];
